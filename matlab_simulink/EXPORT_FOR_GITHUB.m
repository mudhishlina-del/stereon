function EXPORT_FOR_GITHUB(steps)
if nargin<1, steps=1:7; end
%EXPORT_FOR_GITHUB  One-shot archive of every STEREON MATLAB/Simulink result.
%   Run once (MATLAB license ends 29 Dec 2026). Every step is independent:
%   if one fails, the rest still run. Output:
%       <project>\GITHUB_EXPORT\matlab_outputs\
%   Nothing here changes the exhibition code, firmware or thresholds.

here    = fileparts(mfilename('fullpath'));          % ...\STEREON_EXHIBITION_FINAL\matlab_simulink
project = fileparts(fileparts(here));                % ...\SIGNALS AND CIRCUIT PROJECT
out     = fullfile(project,'GITHUB_EXPORT','matlab_outputs');
if ~isfolder(out), mkdir(out); end
addpath(here);
runLog = {};
note = @(s) fprintf('[EXPORT] %s\n',s);

refDir   = fullfile(here,'reference_audio','MATLAB-Handoff','recordings');
droneWav = fullfile(refDir,'drone-playback-center.wav');
roomWav  = fullfile(refDir,'room-background.wav');

%% 1. Full pipeline on the reference drone recording (tests + MATLAB + Simulink)
if ismember(1,steps)
try
    note('1/7 Full pipeline on reference drone recording (with regression tests + Simulink)');
    s = RUN_ECE270(droneWav,'RunTests',true,'RunSimulink',true, ...
        'ShowDashboard',true,'ExportFigures',true, ...
        'OutputRoot',fullfile(out,'pipeline_runs'));
    copyRun(s.runDirectory, fullfile(out,'01_reference_drone_pipeline'));
    exportModel(s.runDirectory, fullfile(out,'01_reference_drone_pipeline'));
    saveOpenFigures(fullfile(out,'01_reference_drone_pipeline'),'dashboard');
    runLog{end+1} = sprintf('1 OK  Simulink: %s', s.simulation.status);
catch e, runLog{end+1} = ['1 FAIL ' e.message]; end
end

%% 2. Full pipeline on a real STEREON device clip (device level calibration)
if ismember(2,steps)
try
    note('2/7 Full pipeline on a real STEREON device clip');
    clips = dir(fullfile(fileparts(here),'results','latest_recordings','*.WAV'));
    assert(~isempty(clips),'No STEREON clips in results\latest_recordings');
    lvl = zeros(numel(clips),1);
    for i=1:numel(clips), x = audioread(fullfile(clips(i).folder,clips(i).name)); lvl(i) = rms(x(:)); end
    [~,best] = max(lvl);                 % loudest clip = the drone playback
    clips = clips(best);
    clip = fullfile(clips(end).folder,clips(end).name);
    cal  = struct('micDistance_m',0.14,'rmsFloor',0.0007,'activityThreshold',0.0009);
    s2 = RUN_ECE270(clip,'Config',cal,'RunTests',false,'RunSimulink',true, ...
        'ShowDashboard',true,'ExportFigures',true, ...
        'OutputRoot',fullfile(out,'pipeline_runs'));
    copyRun(s2.runDirectory, fullfile(out,'02_device_clip_pipeline'));
    exportModel(s2.runDirectory, fullfile(out,'02_device_clip_pipeline'));
    saveOpenFigures(fullfile(out,'02_device_clip_pipeline'),'dashboard');
    runLog{end+1} = sprintf('2 OK  clip %s  Simulink: %s', clips(end).name, s2.simulation.status);
catch e, runLog{end+1} = ['2 FAIL ' e.message]; end
end

%% 3. Butterworth band-pass: magnitude, phase, group delay, pole-zero
if ismember(3,steps)
try
    note('3/7 Butterworth filter response');
    cfg = sentinel_config; Fs = 16000;
    [z,p,k] = butter(cfg.filterPrototypeOrder,cfg.filterBand_Hz/(Fs/2),'bandpass');
    sos = zp2sos(z,p,k);
    [H,f] = freqz(sos,8192,Fs);
    fig = figure('Color','w','Position',[100 100 1200 800]);
    tiledlayout(2,2,'Padding','compact');
    nexttile; semilogx(f,20*log10(abs(H)+eps),'LineWidth',1.5); grid on
    xlim([20 8000]); ylim([-80 5]); xlabel('Frequency (Hz)'); ylabel('Magnitude (dB)');
    title(sprintf('Butterworth band-pass, order %d prototype, %d-%d Hz', ...
        cfg.filterPrototypeOrder,cfg.filterBand_Hz));
    nexttile; semilogx(f,unwrap(angle(H))*180/pi,'LineWidth',1.5); grid on
    xlim([20 8000]); xlabel('Frequency (Hz)'); ylabel('Phase (deg)'); title('Phase response');
    nexttile; [gd,fg] = grpdelay(sos,8192,Fs); semilogx(fg,gd/Fs*1000,'LineWidth',1.5); grid on
    xlim([20 8000]); xlabel('Frequency (Hz)'); ylabel('Group delay (ms)'); title('Group delay');
    nexttile; zplane(z,p); title(sprintf('Pole-zero map (%d biquad sections)',size(sos,1)));
    exportgraphics(fig,fullfile(out,'03_butterworth_response.png'),'Resolution',200);
    savefig(fig,fullfile(out,'03_butterworth_response.fig'));
    writematrix(sos,fullfile(out,'03_butterworth_sos.csv'));
    close(fig);
    runLog{end+1} = '3 OK';
catch e, runLog{end+1} = ['3 FAIL ' e.message]; end
end

%% 4. Spectrograms + spectra: drone vs room background, raw vs filtered
if ismember(4,steps)
try
    note('4/7 Spectrograms and spectra');
    [d,Fs] = audioread(droneWav); [r,~] = audioread(roomWav);
    d = d(:,1); r = r(:,1);
    cfg = sentinel_config;
    [z,p,k] = butter(cfg.filterPrototypeOrder,cfg.filterBand_Hz/(Fs/2),'bandpass');
    sos = zp2sos(z,p,k); df = d;
    for i=1:size(sos,1), df = filter(sos(i,1:3),sos(i,4:6),df); end
    fig = figure('Color','w','Position',[100 100 1400 800]);
    tiledlayout(2,2,'Padding','compact');
    nexttile; spectrogram(d,hann(512),384,1024,Fs,'yaxis'); ylim([0 4]); title('Drone playback: raw');
    nexttile; spectrogram(df,hann(512),384,1024,Fs,'yaxis'); ylim([0 4]); title('Drone playback: Butterworth filtered');
    nexttile; spectrogram(r,hann(512),384,1024,Fs,'yaxis'); ylim([0 4]); title('Room background');
    nexttile;
    [Pd,f] = pwelch(d,hamming(1024),512,2048,Fs); [Pr,~] = pwelch(r,hamming(1024),512,2048,Fs);
    plot(f,10*log10(Pd),f,10*log10(Pr),'LineWidth',1.3); grid on; xlim([0 4000]);
    xlabel('Frequency (Hz)'); ylabel('PSD (dB/Hz)'); legend('Drone playback','Room background');
    title('Welch power spectral density');
    exportgraphics(fig,fullfile(out,'04_spectrograms_and_psd.png'),'Resolution',200);
    savefig(fig,fullfile(out,'04_spectrograms_and_psd.fig'));
    close(fig);
    runLog{end+1} = '4 OK';
catch e, runLog{end+1} = ['4 FAIL ' e.message]; end
end

%% 5. Real-audio validation package (QA, harmonic validation, TDOA validation, poster panel)
if ismember(5,steps)
try
    note('5/7 Real-audio validation package');
    runHandoff(fullfile(here,'reference_audio'));
    src = fullfile(here,'reference_audio','Real_Audio_Validation');
    if isfolder(src), copyfile(src,fullfile(out,'05_real_audio_validation')); end
    saveOpenFigures(fullfile(out,'05_real_audio_validation'),'figure');
    runLog{end+1} = '5 OK';
catch e, runLog{end+1} = ['5 FAIL ' e.message]; end
end

%% 6. Software regression tests on their own
if ismember(6,steps)
try
    note('6/7 Software regression tests');
    t = TEST_ECE270; writetable(t,fullfile(out,'06_software_regression_tests.csv'));
    runLog{end+1} = sprintf('6 OK  %d/%d passed',sum(t.Passed),height(t));
catch e, runLog{end+1} = ['6 FAIL ' e.message]; end
end

%% 7. Environment record
if ismember(7,steps)
try
    note('7/7 Environment');
    v = ver; fid = fopen(fullfile(out,'07_matlab_environment.txt'),'w');
    fprintf(fid,'Exported %s\nMATLAB %s\n\n',datestr(now,31),version);
    for i=1:numel(v), fprintf(fid,'%s %s %s\n',v(i).Name,v(i).Version,v(i).Release); end
    fclose(fid);
    runLog{end+1} = '7 OK';
catch e, runLog{end+1} = ['7 FAIL ' e.message]; end
end

fid = fopen(fullfile(out,'EXPORT_LOG.txt'),'a');
fprintf(fid,'%s\n',runLog{:}); fclose(fid);
fprintf('\n===== EXPORT FOR GITHUB DONE =====\n'); fprintf('%s\n',runLog{:});
fprintf('Everything is in:\n  %s\n',out);
% (folder not auto-opened)
end

function copyRun(runDir,dest)
if ~isfolder(dest), mkdir(dest); end
f = [dir(fullfile(runDir,'*.png')); dir(fullfile(runDir,'*.csv')); ...
     dir(fullfile(runDir,'*.json')); dir(fullfile(runDir,'*.slx')); dir(fullfile(runDir,'*.mat'))];
for i=1:numel(f), copyfile(fullfile(f(i).folder,f(i).name),dest); end
end

function exportModel(runDir,dest)
m = dir(fullfile(runDir,'*.slx'));
for i=1:numel(m)
    [~,name] = fileparts(m(i).name);
    try
        load_system(fullfile(m(i).folder,m(i).name));
        print(['-s' name],'-dpng','-r200',fullfile(dest,['simulink_' name '.png']));
        print(['-s' name],'-dpdf',fullfile(dest,['simulink_' name '.pdf']));
        close_system(name,0);
    catch e
        warning('Model export %s: %s',name,e.message);
    end
end
end

function saveOpenFigures(dest,prefix)
if ~isfolder(dest), mkdir(dest); end
figs = findall(0,'Type','figure');
for i=1:numel(figs)
    try
        nm = sprintf('%s_%02d',prefix,i);
        exportgraphics(figs(i),fullfile(dest,[nm '.png']),'Resolution',200);
        savefig(figs(i),fullfile(dest,[nm '.fig']));
    catch
    end
    close(figs(i));
end
end

function runHandoff(folder)
% Scripts called here may run clear/close all; this keeps them out of the main workspace.
old = pwd; c = onCleanup(@() cd(old));
cd(folder); addpath(folder);
RUN_ECE270_HANDOFF;
end
