function STEREON_DASHBOARD_SYNC(wavFile)
%STEREON_DASHBOARD_SYNC  Keep the STEREON dashboard's Signals page in sync with MATLAB.
%   STEREON_DASHBOARD_SYNC                      analyse the team's drone-playback recording now,
%                                               then watch MATLAB Drive for new recorder clips
%   STEREON_DASHBOARD_SYNC('my.wav')            analyse a specific 16 kHz stereo WAV first
%   STEREON_DASHBOARD_SYNC('')                  only watch for new recorder clips
%
% Every analysis runs the team pipeline: RUN_ECE270 (MATLAB analysis + Simulink verification)
% then EXPORT_ECE270_DASHBOARD, which writes MATLAB Drive/DroneRecorder/analysis-latest.json.
% The dashboard (start_dashboard.bat) polls that file every 3 s. Ctrl+C stops the watcher.
here = fileparts(mfilename('fullpath'));
setenv('STEREON_FAST', '1');   % live mode: skip the slow R2026a model copy (see sentinel_build_model)
% Hide Simulink Diagnostic Viewer pop-ups (background helper, exits with MATLAB)
try
    hider = fullfile(fileparts(fileparts(fileparts(mfilename('fullpath')))), 'tools', 'hide_diag_viewer.ps1');
    if isfile(hider)
        system(['start "" /b powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' hider '"']);
    end
catch
end
addpath(here);
if isfolder('/MATLAB Drive'), drive = '/MATLAB Drive';                 % MATLAB Online
else, drive = fullfile(getenv('USERPROFILE'), 'MATLAB Drive'); end      % desktop MATLAB
archive = fullfile(drive, 'DroneRecorder');
if ~isfolder(archive), mkdir(archive); end
% Keep Simulink's per-run cache files out of the project folder.
try, Simulink.fileGenControl('set', 'CacheFolder', fullfile(tempdir, 'STEREON_slcache'), 'createDir', true); catch, end
if nargin < 1
    % Live mode: no reference recording at start-up - the dashboard shows only the device's real clips.
    % (To demo the reference drone file instead: STEREON_DASHBOARD_SYNC('<path to wav>').)
    wavFile = '';
end
% Level calibration for STEREON's INMP441 mics (measured 2 Dec 2026 on its own 5 s USB clips):
% quiet room frame RMS 0.0002-0.0004, drone playback 0.0014-0.0017 (full scale = 1). The default
% floors (rmsFloor 0.003, activityThreshold 0.055) were set for louder recordings and rejected every
% frame as 'low-energy'. Same algorithm, same values passed to Simulink - only the two level floors move.
stereonCal = struct('micDistance_m', 0.14, 'rmsFloor', 0.0007, 'activityThreshold', 0.0009);
opts = {'Config', stereonCal, 'RunTests', false, 'RunSimulink', true, ...
        'ShowDashboard', ~batchStartupOptionUsed, 'ExportFigures', false, 'OutputRoot', fullfile(tempdir, 'ECE270_runs')};
if strlength(string(wavFile)) > 0
    d = dir(wavFile); if isempty(d), error('STEREON:NoWav', 'WAV not found: %s', wavFile); end
    wavFile = fullfile(d(1).folder, d(1).name);
    fprintf('[STEREON] Analysing %s ...\n', wavFile);
    session = RUN_ECE270(wavFile, opts{:});
    EXPORT_ECE270_DASHBOARD(session, drive);
    fprintf('[STEREON] Exported to dashboard (Simulink %s).\n', session.simulation.status);
end
% Watch for NEW recorder clips only (existing ones are left alone).
% r16i: every new clip is analysed, oldest first. A clip is only skipped when MATLAB falls more
% than maxBacklog clips behind, and every skip is written to the ledger - nothing is dropped silently.
% matlab-ledger.csv  : one row per clip (analysed / skipped / failed, with timings)
% matlab-status.json : heartbeat + counts + pending list, read by the dashboard (STALE / OFFLINE)
maxBacklog = 4;                         % 4 clips = 20 s of audio waiting -> skip older ones
existing = listClips(archive);
seen = containers.Map('KeyType', 'char', 'ValueType', 'logical');
for k = 1:numel(existing), seen(existing{k}) = true; end
ledger = fullfile(archive, 'matlab-ledger.csv');
if ~isfile(ledger)
    fid = fopen(ledger, 'w'); fprintf(fid, 'file,status,queued_ms,started_ms,run_done_ms,exported_ms,run_s,export_s,simulink,message\n'); fclose(fid);
end
W = struct('started_ms', nowMs(), 'processed', 0, 'skipped', 0, 'failed', 0, 'state', 'idle', ...
    'current', '', 'last_file', '', 'last_done_ms', 0, 'last_error', '', 'recent_skipped', {{}});
queuedAt = containers.Map('KeyType', 'char', 'ValueType', 'double');
pending = {};
fprintf('[STEREON] Watching %s for new ESP32 clips (USB + Wi-Fi). Press Ctrl+C to stop.\n', archive);
lastFigure = tic; lastBeat = 0;
while true
    clips = listClips(archive);
    fresh = clips(~isKey(seen, clips));
    for k = 1:numel(fresh), seen(fresh{k}) = true; queuedAt(fresh{k}) = nowMs(); end
    pending = [pending, fresh]; %#ok<AGROW>
    pending = pending(cellfun(@(n) isfile(fullfile(archive, n)), pending));   % reader may have trimmed it
    if numel(pending) > maxBacklog
        drop = pending(1:end-maxBacklog); pending = pending(end-maxBacklog+1:end);
        for k = 1:numel(drop)
            writeLedger(ledger, drop{k}, 'skipped', queuedAt, NaN, NaN, NaN, '', sprintf('backlog > %d clips', maxBacklog));
            W.skipped = W.skipped + 1; W.recent_skipped = [W.recent_skipped(max(1, end-18):end), drop(k)];
        end
        fprintf('[STEREON] MATLAB fell behind: skipped %d clip(s), logged in matlab-ledger.csv\n', numel(drop));
    end
    if ~isempty(pending)
        name = pending{1}; pending(1) = [];
        wav = fullfile(archive, name);
        W.state = 'analysing'; W.current = name; writeStatus(archive, W, pending); lastBeat = nowMs();
        pause(0.2);   % writers rename finished files into place, so a short settle is enough
        t0 = nowMs(); t1 = NaN; t2 = NaN;
        try
            fprintf('[STEREON] New clip %s - analysing...\n', name);
            % MATLAB figure only every 30 s (it takes focus); the web dashboard updates every clip.
            showFig = ~batchStartupOptionUsed && toc(lastFigure) >= 30;  % hidden (-batch) mode: no windows
            runOpts = opts; runOpts{find(strcmp(runOpts, 'ShowDashboard')) + 1} = showFig;
            if showFig
                close(findall(groot, 'Type', 'figure', '-regexp', 'Name', 'ACOUSTIC SENTINEL'));
                lastFigure = tic;
            end
            session = RUN_ECE270(wav, runOpts{:});
            t1 = nowMs();
            EXPORT_ECE270_DASHBOARD(session, drive);
            t2 = nowMs();
            W.processed = W.processed + 1; W.last_file = name; W.last_done_ms = t2; W.last_error = '';
            writeLedger(ledger, name, 'analysed', queuedAt, t0, t1, t2, session.simulation.status, '');
            fprintf('[STEREON] Exported %s in %.1f s (Simulink %s, %d waiting).\n', name, (t2 - t0)/1000, session.simulation.status, numel(pending));
        catch e
            W.failed = W.failed + 1; W.last_error = [name ': ' e.message];
            writeLedger(ledger, name, 'failed', queuedAt, t0, t1, t2, '', e.message);
            warning('STEREON:Sync', '%s: %s', name, e.message);
        end
        W.state = 'idle'; W.current = '';
        writeStatus(archive, W, pending); lastBeat = nowMs();
    else
        if nowMs() - lastBeat > 2000, writeStatus(archive, W, pending); lastBeat = nowMs(); end
        pause(0.25);
    end
end
end

function t = nowMs()
t = round(posixtime(datetime('now', 'TimeZone', 'UTC')) * 1000);
end

function writeLedger(ledger, name, status, queuedAt, t0, t1, t2, simulink, message)
q = NaN; if isKey(queuedAt, name), q = queuedAt(name); remove(queuedAt, name); end
fid = fopen(ledger, 'a');
if fid < 0, return; end
fprintf(fid, '%s,%s,%.0f,%.0f,%.0f,%.0f,%.3f,%.3f,%s,"%s"\n', name, status, q, t0, t1, t2, ...
    (t1 - t0)/1000, (t2 - t1)/1000, simulink, strrep(message, '"', ''''));
fclose(fid);
end

function writeStatus(archive, W, pending)
S = W; S.heartbeat_ms = nowMs(); S.pending = pending; S.pending_count = numel(pending); S.max_backlog = 4;
target = fullfile(archive, 'matlab-status.json'); tmp = [target '.tmp'];
fid = fopen(tmp, 'w'); if fid < 0, return; end
fprintf(fid, '%s', jsonencode(S)); fclose(fid);
movefile(tmp, target, 'f');
end

function names = listClips(archive)
files = dir(fullfile(archive, '*.WAV'));
names = {files.name};
names = sort(names(~cellfun(@isempty, regexp(names, '^\d{9}\.WAV$', 'once'))));
end
