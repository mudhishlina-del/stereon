function info = sentinel_build_model(a,runDir)
%SENTINEL_BUILD_MODEL Build native SLX using core, sample-based Simulink.
% Every dependency is stored in MODEL workspace, saved inside this SLX.
% MATLAB computes features; Simulink computes filters, envelopes and gated
% candidate logic from the CURRENT run. It does not calculate FFT or TDOA.
[~,tag] = fileparts(runDir);
model = matlab.lang.makeValidName(['ASv2_' tag]);
assert(~bdIsLoaded(model),'ECE270:ModelName','Model name already loaded: %s',model);
load_system('simulink');
new_system(model);
cleanup = onCleanup(@() close_system(model,0));
set_param(model,'SolverType','Fixed-step','Solver','FixedStepDiscrete', ...
    'FixedStep',num2str(1/a.Fs,17),'StartTime','0', ...
    'StopTime',num2str(a.time(end),17),'ReturnWorkspaceOutputs','on');
ws = get_param(model,'ModelWorkspace');
ws.DataSource = 'Model File';
inputNames = fieldnames(a.inputs);
for k = 1:numel(inputNames), assignin(ws,inputNames{k},a.inputs.(inputNames{k})); end
assignin(ws,'sentinel_sos',a.sos);
assignin(ws,'sentinel_alpha',a.alpha);
assignin(ws,'sentinel_activity_threshold',a.config.activityThreshold);
assignin(ws,'sentinel_score_threshold',a.config.harmonicScoreThreshold);
assignin(ws,'sentinel_min_harmonics',a.config.minHarmonics);
Ts = num2str(1/a.Fs,17);
for channel = 1:2
    if channel==1, side='Left'; variable='left_data'; else, side='Right'; variable='right_data'; end
    y = 70+(channel-1)*160;
    addSource(model,['Mic_' side],variable,Ts,[35 y 170 y+35]);
    previous = ['Mic_' side];
    for section = 1:size(a.sos,1)
        name=sprintf('Bandpass_%s_SOS%d',side,section);
        x=205+(section-1)*140;
        add_block('simulink/Discrete/Discrete Filter',[model '/' name], ...
            'Numerator',sprintf('sentinel_sos(%d,1:3)',section), ...
            'Denominator',sprintf('sentinel_sos(%d,4:6)',section), ...
            'FilterStructure','Direct form II','InputProcessing','Elements as channels (sample based)', ...
            'SampleTime',Ts,'Position',[x y x+115 y+35]);
        add_line(model,[previous '/1'],[name '/1'],'autorouting','on');
        previous=name;
    end
    addSink(model,['Filtered_' side],['sim_filtered_' lower(side)],[820 y-40 960 y-10]);
    add_line(model,[previous '/1'],['Filtered_' side '/1'],'autorouting','on');
    add_block('simulink/Math Operations/Abs',[model '/Abs_' side], ...
        'Position',[810 y 850 y+35]);
    add_line(model,[previous '/1'],['Abs_' side '/1'],'autorouting','on');
    add_block('simulink/Discrete/Discrete Filter',[model '/Envelope_' side], ...
        'Numerator','sentinel_alpha','Denominator','[1 -(1-sentinel_alpha)]', ...
        'SampleTime',Ts,'Position',[890 y 1010 y+35]);
    add_line(model,['Abs_' side '/1'],['Envelope_' side '/1'],'autorouting','on');
    addSink(model,['Envelope_Log_' side],['sim_envelope_' lower(side)],[1060 y 1210 y+35]);
    add_line(model,['Envelope_' side '/1'],['Envelope_Log_' side '/1'],'autorouting','on');
end
add_block('simulink/Logic and Bit Operations/Compare To Constant',[model '/Activity'], ...
    'const','sentinel_activity_threshold','relop','>', ...
    'Position',[1040 350 1180 385]);
add_line(model,'Envelope_Left/1','Activity/1','autorouting','on');
addSink(model,'Activity_Flag','sim_activity_flag',[1260 350 1410 385]);
add_line(model,'Activity/1','Activity_Flag/1','autorouting','on');
addSource(model,'Harmonic_Score','harmonic_score_data',Ts,[35 430 190 465]);
add_block('simulink/Logic and Bit Operations/Compare To Constant',[model '/Score_Above_Threshold'], ...
    'const','sentinel_score_threshold','relop','>','Position',[250 430 430 465]);
add_line(model,'Harmonic_Score/1','Score_Above_Threshold/1','autorouting','on');
addSource(model,'Harmonic_Count','harmonic_count_data',Ts,[35 510 190 545]);
add_block('simulink/Logic and Bit Operations/Compare To Constant',[model '/Enough_Harmonics'], ...
    'const','sentinel_min_harmonics','relop','>=','Position',[250 510 430 545]);
add_line(model,'Harmonic_Count/1','Enough_Harmonics/1','autorouting','on');
addSource(model,'Harmonic_Validity','harmonic_valid_data',Ts,[35 590 190 625]);
add_block('simulink/Logic and Bit Operations/Compare To Constant',[model '/Valid_Harmonic_Feature'], ...
    'const','0.5','relop','>','Position',[250 590 430 625]);
add_line(model,'Harmonic_Validity/1','Valid_Harmonic_Feature/1','autorouting','on');
add_block('simulink/Logic and Bit Operations/Logical Operator',[model '/Harmonic_Candidate'], ...
    'Operator','AND','Inputs','4','Position',[700 430 760 555]);
add_line(model,'Activity/1','Harmonic_Candidate/1','autorouting','on');
add_line(model,'Score_Above_Threshold/1','Harmonic_Candidate/2','autorouting','on');
add_line(model,'Enough_Harmonics/1','Harmonic_Candidate/3','autorouting','on');
add_line(model,'Valid_Harmonic_Feature/1','Harmonic_Candidate/4','autorouting','on');
addSink(model,'Harmonic_Alert','sim_harmonic_flag',[840 470 1010 505]);
add_line(model,'Harmonic_Candidate/1','Harmonic_Alert/1','autorouting','on');
addSource(model,'TDOA_Angle','tdoa_angle_data',Ts,[35 710 190 745]);
addSource(model,'TDOA_Validity','tdoa_valid_data',Ts,[35 790 190 825]);
addSink(model,'Direction_Output','sim_direction',[350 710 520 745]);
addSink(model,'Direction_Valid_Output','sim_direction_valid',[350 790 520 825]);
add_line(model,'TDOA_Angle/1','Direction_Output/1','autorouting','on');
add_line(model,'TDOA_Validity/1','Direction_Valid_Output/1','autorouting','on');
modelFile = fullfile(runDir,[model '.slx']);
save_system(model,modelFile);
info = struct('name',model,'file',modelFile,'release',version('-release'), ...
    'R2026aExport','','workspace','Model File; no base-workspace variables');
release = strrep(version('-release'),'R','');
% STEREON live mode (STEREON_FAST=1): skip the R2026a copy - it is only for sharing the model,
% it is slow, and on R2026b it raises the physmod plugin error that pops up the Diagnostic Viewer.
if ~strcmp(getenv('STEREON_FAST'),'1') && ~strcmpi(release,'2026a') && str2double(release(1:4))>=2026
    target=fullfile(runDir,[model '_R2026a.slx']);
    Simulink.exportToVersion(model,target,'R2026a');
    info.R2026aExport=target;
end
% close_system occurs here; callers load exactly the new model's full path.
end

function addSource(model,name,variable,Ts,position)
add_block('simulink/Sources/From Workspace',[model '/' name], ...
    'VariableName',variable,'SampleTime',Ts,'Interpolate','off', ...
    'OutputAfterFinalValue','Holding final value','Position',position);
end

function addSink(model,name,variable,position)
add_block('simulink/Sinks/To Workspace',[model '/' name], ...
    'VariableName',variable,'SaveFormat','Timeseries','MaxDataPoints','inf', ...
    'SampleTime','-1','Decimation','1','Position',position);
end
