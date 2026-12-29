function fig = DASHBOARD_ECE270_PRO(session)
%DASHBOARD_ECE270_PRO Original ACOUSTIC SENTINEL layout with current-run data.
% No load of archived results, global state, or base-workspace variables.
if nargin<1
    RUN_ECE270;
    fig = gcf;
    return;
end
a = session.analysis;
left_data = a.inputs.left_data;
right_data = a.inputs.right_data;
filtered = a.filtered;
harmonic_score_data = a.inputs.harmonic_score_data;
tdoa_angle_data = [a.time,a.reference.display_angle_deg];
Fs = a.Fs;
F = a.spectrum.frequency_Hz;
A = a.spectrum.amplitude;
strongestPeak = a.summary.strongest_peak_70_800_Hz;
meanScore = 100*a.summary.harmonic_band_energy_mean;
sourceLabel = a.source.label;
meanAngle = a.summary.median_valid_angle_deg;
if isfinite(strongestPeak), peakLabel=sprintf('%.1f Hz',strongestPeak); else, peakLabel='NO PEAK'; end
if isfinite(meanScore), scoreLabel=sprintf('%.1f%%',meanScore); else, scoreLabel='UNAVAILABLE'; end
if isfinite(meanAngle)
    angleLabel = sprintf('%+.1f deg',meanAngle);
else
    angleLabel = 'UNRELIABLE';
end
if strcmp(session.simulation.status,'PASSED')
    audioFlag = session.simulation.logs.sim_activity_flag;
    harmonicFlag = session.simulation.logs.sim_harmonic_flag;
    alertLabel = 'SIMULINK CANDIDATE';
else
    audioFlag = struct('Time',a.time,'Data',a.reference.activity);
    harmonicFlag = struct('Time',a.time,'Data',a.reference.candidate);
    alertLabel = 'MATLAB REF CANDIDATE';
end
activityPct = 100*mean(audioFlag.Data>0);
alertPct = 100*mean(harmonicFlag.Data>0);

%% Palette / figure setup (all native MATLAB graphics)
bg    = [0.045 0.067 0.099];
panel = [0.079 0.112 0.157];
panel2= [0.095 0.140 0.182];
white = [0.930 0.956 0.977];
muted = [0.577 0.673 0.749];
gridC = [0.345 0.430 0.510];
teal  = [0.19 0.89 0.77];
blue  = [0.31 0.69 1.00];
amber = [1.00 0.69 0.35];
red   = [1.00 0.41 0.47];

fig = figure('Name','ECE270 | ACOUSTIC SENTINEL | Engineering Dashboard', ...
    'NumberTitle','off','Color',bg,'Units','pixels', ...
    'Position',[60 40 1460 880]);
set(fig,'InvertHardcopy','off');

% Top accent stripe + brand header
annotation(fig,'rectangle',[0.025 0.950 0.950 0.006], ...
    'Color',teal,'FaceColor',teal,'LineStyle','none');
annotation(fig,'textbox',[0.033 0.897 0.64 0.052], ...
    'String','ACOUSTIC SENTINEL','FontSize',25,'FontWeight','bold', ...
    'FontName','Arial','Color',white,'LineStyle','none', ...
    'VerticalAlignment','middle');
annotation(fig,'textbox',[0.034 0.862 0.64 0.035], ...
    'String','ECE270   /   SIGNALS & SYSTEMS   /   DUAL MICROPHONE ANALYSIS', ...
    'FontSize',10,'FontName','Arial','Color',muted,'LineStyle','none');
annotation(fig,'rectangle',[0.760 0.885 0.204 0.042], ...
    'FaceColor',panel2,'Color',teal,'LineWidth',0.9);
annotation(fig,'textbox',[0.765 0.888 0.193 0.033], ...
    'String',sourceLabel,'HorizontalAlignment','center', ...
    'VerticalAlignment','middle','FontSize',9,'FontWeight','bold', ...
    'Color',teal,'FontName','Arial','LineStyle','none');

%% Four numeric indicator cards
metrics = {
    'FFT PEAK / 70-800 Hz',peakLabel,blue;
    'HARMONIC BAND ENERGY',scoreLabel,teal;
    'VALID SOUND DIRECTION',angleLabel,amber;
    alertLabel,            sprintf('%.1f%% ON',alertPct),red};
cardX = [0.035 0.275 0.515 0.755];
for k = 1:4
    xx = cardX(k);
    annotation(fig,'rectangle',[xx 0.740 0.210 0.106], ...
        'FaceColor',panel2,'Color',[0.175 0.225 0.280],'LineWidth',0.8);
    annotation(fig,'rectangle',[xx 0.740 0.004 0.106], ...
        'FaceColor',metrics{k,3},'Color',metrics{k,3},'LineStyle','none');
    annotation(fig,'textbox',[xx+0.014 0.800 0.185 0.030], ...
        'String',metrics{k,1},'FontName','Arial','FontSize',9, ...
        'FontWeight','bold','Color',muted,'LineStyle','none');
    annotation(fig,'textbox',[xx+0.014 0.752 0.188 0.052], ...
        'String',metrics{k,2},'FontName','Arial','FontSize',20, ...
        'FontWeight','bold','Color',metrics{k,3},'LineStyle','none');
end

%% Six analysis panels in a clear 3-by-2 grid
positions = [
    0.055 0.447 0.278 0.236;
    0.375 0.447 0.278 0.236;
    0.695 0.447 0.278 0.236;
    0.055 0.133 0.278 0.236;
    0.375 0.133 0.278 0.236;
    0.695 0.133 0.278 0.236];
axs = gobjects(6,1);
for k = 1:6
    ax = axes('Parent',fig,'Position',positions(k,:),'Color',panel, ...
        'Box','off','FontName','Arial','FontSize',9, ...
        'XColor',muted,'YColor',muted, ...
        'GridColor',gridC,'GridAlpha',0.18, ...
        'LineWidth',0.8,'Layer','top');
    grid(ax,'on');
    axs(k) = ax;
end

% 01: dual microphone samples, first 80 ms
ax=axs(1); hold(ax,'on');
t = left_data(:,1);
idx = find(t <= min(t(end),0.08));
if numel(idx)>1300, idx=idx(unique(round(linspace(1,numel(idx),1300)))); end
plot(ax,left_data(idx,1),left_data(idx,2),'Color',blue,'LineWidth',1.10);
plot(ax,right_data(idx,1),right_data(idx,2),'Color',amber,'LineWidth',0.95);
title(ax,'01  /  MICROPHONE L + R','Color',white,'FontSize',11,'FontWeight','bold');
xlabel(ax,'Time (s)','Color',muted); ylabel(ax,'Amplitude','Color',muted);
legend(ax,{'LEFT','RIGHT'},'TextColor',white,'Color',panel, ...
    'EdgeColor',gridC,'FontSize',8,'Location','northeast');

% 02: FFT spectrum
ax=axs(2); hold(ax,'on');
plot(ax,F,A,'Color',teal,'LineWidth',1.15);
xlim(ax,[0 min(Fs/2,3000)]);
title(ax,'02  /  FREQUENCY SPECTRUM','Color',white,'FontSize',11,'FontWeight','bold');
xlabel(ax,'Frequency (Hz)','Color',muted); ylabel(ax,'Amplitude','Color',muted);

% 03: before/after filter
ax=axs(3); hold(ax,'on');
plot(ax,left_data(idx,1),left_data(idx,2),'Color',[0.48 0.58 0.66],'LineWidth',0.80);
plot(ax,left_data(idx,1),filtered(idx,1),'Color',teal,'LineWidth',1.10);
title(ax,'03  /  DIGITAL FILTERING','Color',white,'FontSize',11,'FontWeight','bold');
xlabel(ax,'Time (s)','Color',muted); ylabel(ax,'Amplitude','Color',muted);
legend(ax,{'RAW','FILTERED'},'TextColor',white,'Color',panel, ...
    'EdgeColor',gridC,'FontSize',8,'Location','northeast');

% 04: harmonic-energy feature (not confidence or classification accuracy)
ax=axs(4); hold(ax,'on');
stairs(ax,harmonic_score_data(:,1),100*harmonic_score_data(:,2), ...
    'Color',blue,'LineWidth',1.80);
yline(ax,100*a.config.harmonicScoreThreshold,'--','Color',amber,'LineWidth',1.0);
ylim(ax,[0 105]);
xlim(ax,[0 a.time(end)]);
title(ax,'04  /  HARMONIC ENERGY','Color',white,'FontSize',11,'FontWeight','bold');
xlabel(ax,'Time (s)','Color',muted); ylabel(ax,'Selected bands (%)','Color',muted);

% 05: direction estimate over time (TDOA done in MATLAB)
ax=axs(5); hold(ax,'on');
plot(ax,tdoa_angle_data(:,1),tdoa_angle_data(:,2), ...
    'Color',amber,'LineWidth',1.8);
yline(ax,0,':','Color',muted,'LineWidth',1);
ylim(ax,[-90 90]);
xlim(ax,[0 a.time(end)]);
title(ax,'05  /  VALID TDOA DIRECTION','Color',white,'FontSize',11,'FontWeight','bold');
xlabel(ax,'Time (s)','Color',muted); ylabel(ax,'Angle (deg)','Color',muted);

% 06: alert output from Simulink
ax=axs(6); hold(ax,'on');
aT=double(harmonicFlag.Time(:));
aY=double(harmonicFlag.Data(:)>0);
% Preserve every transition; uniform decimation can hide short alerts.
changes=find([true;diff(aY)~=0]);
dec=unique([1;numel(aY);changes;max(1,changes-1)]);
aT=aT(dec); aY=aY(dec);
stairs(ax,aT,aY,'Color',red,'LineWidth',1.8);
ylim(ax,[-0.10 1.10]); yticks(ax,[0 1]); yticklabels(ax,{'OFF','ON'});
xlim(ax,[0 a.time(end)]);
title(ax,['06  /  ' alertLabel],'Color',white,'FontSize',11,'FontWeight','bold');
xlabel(ax,'Time (s)','Color',muted); ylabel(ax,'State','Color',muted);

%% Footer: precise provenance and limitations
annotation(fig,'rectangle',[0.035 0.090 0.930 0.002], ...
    'FaceColor',[0.20 0.28 0.34],'Color',[0.20 0.28 0.34],'LineStyle','none');
annotation(fig,'textbox',[0.038 0.012 0.925 0.068], ...
    'String',sprintf(['SOURCE: %s | Activity %.1f%% of time | Valid direction %.1f%% of time\n' ...
    'MATLAB: FFT/TDOA/features; Simulink: filters/envelopes/gated candidate. Status: %s\n' ...
    'Candidate ON is time occupancy, not drone identity or detection accuracy. Angles localize coherent sound.'], ...
    sourceLabel,activityPct,100*session.analysis.summary.valid_direction_time_fraction, ...
    session.simulation.status), ...
    'FontSize',9,'FontName','Arial','Color',muted, ...
    'LineStyle','none','VerticalAlignment','middle');

fprintf('\nECE270 - PRO DASHBOARD - %s\n',sourceLabel);
fprintf('Peak %.1f Hz | harmonic %.1f%% | angle %.2f deg | alert ON %.1f%% of time\n', ...
    strongestPeak,meanScore,meanAngle,alertPct);
fprintf('The scores are not drone detection accuracy.\n');

% Export the report figure before adding UI controls, which exportgraphics
% does not capture. The interactive window then receives standard buttons.
if session.options.ExportFigures
    exportgraphics(fig,fullfile(session.runDirectory,'ACOUSTIC_SENTINEL.png'),'Resolution',150);
end
if session.options.ShowDashboard
    uicontrol(fig,'Style','pushbutton','Units','normalized', ...
        'Position',[0.765 0.958 0.20 0.030],'String','Import stereo WAV', ...
        'BackgroundColor',panel2,'ForegroundColor',white,'FontWeight','bold', ...
        'Callback',@(src,event) importRecording(fig,session.analysis.config,session.options));
    uicontrol(fig,'Style','pushbutton','Units','normalized', ...
        'Position',[0.555 0.958 0.19 0.030],'String','Synthetic demo', ...
        'BackgroundColor',panel2,'ForegroundColor',teal, ...
        'Callback',@(src,event) runNewInput('',fig,session.analysis.config,session.options));
end
end

function importRecording(oldFigure,cfg,options)
[file,folder]=uigetfile('*.wav','Choose synchronized stereo WAV (origin unverified)');
if isequal(file,0), return; end
runNewInput(fullfile(folder,file),oldFigure,cfg,options);
end

function runNewInput(file,oldFigure,cfg,options)
try
    RUN_ECE270(file,'Config',cfg,'RunTests',false, ...
        'RunSimulink',options.RunSimulink,'ExportFigures',options.ExportFigures);
    if isgraphics(oldFigure), close(oldFigure); end
catch exception
    errordlg(exception.message,'ACOUSTIC SENTINEL input error');
end
end
