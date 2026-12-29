%% ECE270 | ACOUSTIC SENTINEL | Part 4 - MATLAB Real-Audio Handoff
% ONE-COMMAND START for this portable, independent analysis package.
%
% Prerequisites: MATLAB + Signal Processing Toolbox; the supplied WAV files.
% These are phone-playback/room/fan tests, NOT verified airborne-drone detection.
% This package deliberately excludes Acoustic Sentinel v2 and its Simulink model.
% Move the WHOLE folder together. Do not rename individual .m files.
%
% Start by running: RUN_ECE270_HANDOFF

cd(fileparts(mfilename('fullpath')));
assert(isfolder(fullfile(pwd,'MATLAB-Handoff','recordings')), ...
       'Recordings folder is missing. Keep the original ZIP folder structure.');
ECE270_RECORDING_QA();
run('ECE270_REAL_AUDIO_VALIDATION.m');
run('ECE270_TDOA_REAL_VALIDATION.m');
ECE270_REAL_AUDIO_DASHBOARD_FINAL();
fprintf('\nECE270 HANDOFF COMPLETED.\n');
fprintf('Figures/CSVs are under: %s\n', fullfile(pwd,'Real_Audio_Validation'));
