function session = RUN_ECE270(wavFile,varargin)
%RUN_ECE270 One entry point: tests -> audio -> features -> Simulink -> dashboard.
%   RUN_ECE270                          explicitly synthetic RIGHT demo
%   RUN_ECE270('recording.wav')         imported stereo; origin unverified
%   RUN_ECE270('recording.wav','Config',struct('micDistance_m',0.14))
% Requires MATLAB + Signal Processing Toolbox + Simulink. No DSP toolbox.
% Set RunSimulink=false only for a clearly labeled MATLAB-reference run.
if nargin<1, wavFile=''; end
root=fileparts(mfilename('fullpath'));
parser=inputParser;
addParameter(parser,'Config',struct,@(x)isstruct(x)&&isscalar(x));
addParameter(parser,'SyntheticCase','right',@(x)ischar(x)||(isstring(x)&&isscalar(x)));
addParameter(parser,'RunTests',true,@(x)islogical(x)&&isscalar(x));
addParameter(parser,'RunSimulink',true,@(x)islogical(x)&&isscalar(x));
addParameter(parser,'ShowDashboard',true,@(x)islogical(x)&&isscalar(x));
addParameter(parser,'ExportFigures',true,@(x)islogical(x)&&isscalar(x));
addParameter(parser,'OutputRoot',fullfile(root,'runs'), ...
    @(x)ischar(x)||(isstring(x)&&isscalar(x)));
parse(parser,varargin{:}); options=parser.Results;
cfg=sentinel_config(options.Config);
required={'butter','zp2sos','hann','xcorr'};
for k=1:numel(required)
    assert(~isempty(which(required{k})),'ECE270:Dependency', ...
        'Required function unavailable: %s. Check Signal Processing Toolbox.',required{k});
end
tests=table;
if options.RunTests
    fprintf('Running synthetic SOFTWARE regression tests (not detection accuracy)...\n');
    tests=TEST_ECE270; disp(tests);
    assert(all(tests.Passed),'ECE270:Regression', ...
        'A software regression failed. Read the observations above before proceeding.');
end
if strlength(string(wavFile))==0
    [audio,Fs,source]=sentinel_synthetic(options.SyntheticCase,cfg);
else
    wavFile=char(wavFile);
    assert(isfile(wavFile),'ECE270:Input','WAV file not found: %s',wavFile);
    [~,~,extension]=fileparts(wavFile);
    assert(strcmpi(extension,'.wav'),'ECE270:Input','Select a stereo WAV file.');
    [audio,Fs]=audioread(wavFile);
    [ok,attributes]=fileattrib(wavFile);
    if ok, inputPath=attributes.Name; else, inputPath=wavFile; end
    details=dir(wavFile);
    source=struct('kind','file_unverified','label','AUDIO FILE - ORIGIN UNVERIFIED', ...
        'caseName','','seed',[],'expectedAngle_deg',NaN,'hardwareValidated',false, ...
        'file',inputPath,'file_bytes',details.bytes,'file_modified',details.date);
end
fprintf('Analyzing %s at %.0f Hz...\n',source.label,Fs);
a=sentinel_analyze(audio,Fs,cfg,source);
parent=fullfile(char(options.OutputRoot),source.kind);
if ~isfolder(parent), mkdir(parent); end
tag=datestr(now,'yyyymmdd_HHMMSSFFF'); runDir=fullfile(parent,tag); count=1;
while isfolder(runDir)
    runDir=fullfile(parent,sprintf('%s_%d',tag,count)); count=count+1;
end
mkdir(runDir);
simulation=struct('status','NOT_RUN','message','RunSimulink=false was selected.', ...
    'outputSource','MATLAB REFERENCE');
if options.RunSimulink
    try
        assert(~isempty(which('sim')) && license('test','Simulink'), ...
            'ECE270:Simulink','Simulink is unavailable or unlicensed.');
        simulation=sentinel_simulate(a,runDir);
    catch exception
        simulation=struct('status','FAILED','message',exception.message, ...
            'identifier',exception.identifier,'outputSource','MATLAB REFERENCE - SIMULINK FAILED');
        warning('ECE270:SimulationFailed', ...
            'Simulink failed: %s. Dashboard is explicitly a MATLAB reference.',exception.message);
    end
end
session=struct('projectVersion',cfg.projectVersion,'created',datestr(now,31), ...
    'matlabRelease',version('-release'),'runDirectory',runDir, ...
    'analysis',a,'simulation',simulation,'softwareTests',tests,'options',options);
save(fullfile(runDir,'session.mat'),'session','-v7.3');
writetable(struct2table(a.harmonicFrames),fullfile(runDir,'harmonic_frames.csv'));
writetable(struct2table(a.directionFrames),fullfile(runDir,'direction_frames.csv'));
if ~isempty(tests), writetable(tests,fullfile(runDir,'software_tests.csv')); end
summary=struct('source',source,'results',a.summary,'config',cfg, ...
    'matlab_release',session.matlabRelease,'simulink_status',simulation.status, ...
    'simulink_message',simulation.message,'classification_accuracy',[]);
fid=fopen(fullfile(runDir,'summary.json'),'w');
assert(fid>=0,'ECE270:Output','Cannot write summary.json');
fileCleanup=onCleanup(@() fclose(fid));
fprintf(fid,'%s',jsonencode(summary,'PrettyPrint',true)); clear fileCleanup;
if options.ShowDashboard || options.ExportFigures
    fig=DASHBOARD_ECE270_PRO(session);
    if ~options.ShowDashboard, close(fig); end
end
fprintf('\nACOUSTIC SENTINEL v%s | %s\n',cfg.projectVersion,source.label);
fprintf('Simulink: %s\n%s\n',simulation.status,simulation.message);
fprintf('Direction: %s | valid time %.1f%% | outputs: %s\n', ...
    a.summary.estimated_direction,100*a.summary.valid_direction_time_fraction,runDir);
fprintf('Harmonic candidates and synthetic software tests are NOT detection accuracy.\n');
end
