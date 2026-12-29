function session = RUN_SYNCED_ECE270(driveFolder, varargin)
% Analyze the highest-numbered completed WAV synced from the recorder.
archive = fullfile(driveFolder, 'DroneRecorder');
files = dir(fullfile(archive, '*.WAV'));
names = {files.name};
valid = ~cellfun(@isempty, regexp(names, '^\d{9}\.WAV$', 'once'));
names = sort(names(valid));
assert(~isempty(names), 'ECE270:NoSyncedClips', ...
    'No numbered recorder WAVs found in %s.', archive);
wav = fullfile(archive, names{end});
info = audioinfo(wav);
assert(info.NumChannels == 2 && info.SampleRate == 16000 && info.BitsPerSample == 16, ...
    'ECE270:Format', 'Expected a 16 kHz, 16-bit stereo recorder WAV.');
session = RUN_ECE270(wav, 'Config', struct('micDistance_m', 0.14), ...
    'RunTests', false, 'OutputRoot', fullfile(tempdir, 'ECE270_runs'), varargin{:});
EXPORT_ECE270_DASHBOARD(session, driveFolder);
end
