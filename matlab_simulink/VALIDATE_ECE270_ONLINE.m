function report = VALIDATE_ECE270_ONLINE
%VALIDATE_ECE270_ONLINE Additional actual-MATLAB integration acceptance checks.
% This is optional verification; RUN_ECE270 remains the one main command.
baseline=RUN_ECE270('','ShowDashboard',false,'ExportFigures',false);
assert(strcmp(baseline.simulation.status,'PASSED'),'ECE270:OnlineAcceptance', ...
    'Baseline Simulink failed: %s',baseline.simulation.message);
% A new WAV must replace every input/feature/flag. Synthetic silence remains
% explicitly synthetic in this test's description; imported-file provenance
% is conservatively unverified, never automatically real hardware.
wav=fullfile(baseline.runDirectory,'SYNTHETIC_silence_import_test.wav');
audiowrite(wav,zeros(size(baseline.analysis.audio_original)),baseline.analysis.Fs);
changed=RUN_ECE270(wav,'RunTests',false,'ShowDashboard',false,'ExportFigures',false);
assert(strcmp(changed.simulation.status,'PASSED'),'ECE270:OnlineAcceptance', ...
    'Changed-input Simulink failed: %s',changed.simulation.message);
assert(~any(changed.analysis.reference.candidate) && ...
    ~any(changed.analysis.reference.direction_valid),'ECE270:OnlineAcceptance','Stale features detected.');
% Open the SAVED self-contained model, after the pipeline closed it. Model
% workspace inputs must survive without any base-workspace initialization.
load_system(changed.simulation.model.file);
cleanup=onCleanup(@() close_system(changed.simulation.model.name,0));
out=sim(changed.simulation.model.name);
flag=out.get('sim_harmonic_flag');
assert(~any(flag.Data(:)),'ECE270:OnlineAcceptance','Standalone model data mismatch.');
% Keep the baseline harmonic features, but remove the CURRENT microphone
% input with SimulationInput. The audio-energy gate must suppress candidates.
clear cleanup;
load_system(baseline.simulation.model.file);
cleanup=onCleanup(@() close_system(baseline.simulation.model.name,0));
in=Simulink.SimulationInput(baseline.simulation.model.name);
zeroData=[baseline.analysis.time,zeros(numel(baseline.analysis.time),1)];
in=setVariable(in,'left_data',zeroData,'Workspace',baseline.simulation.model.name);
in=setVariable(in,'right_data',zeroData,'Workspace',baseline.simulation.model.name);
out=sim(in); flag=out.get('sim_harmonic_flag');
assert(~any(flag.Data(:)),'ECE270:OnlineAcceptance','Audio gate did not suppress stale harmonic scores.');
report=table(["Baseline regression + simulation";"New stereo WAV replaces input"; ...
    "Saved model runs independently";"Microphone gate suppresses stale features"], ...
    true(4,1),'VariableNames',{'Check','Passed'});
writetable(report,fullfile(baseline.runDirectory,'online_integration_acceptance.csv'));
disp(report);
fprintf('Software integration checks only. Dashboard appearance and hardware remain separate checks.\n');
end
