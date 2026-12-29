function fig = ECE270_REAL_AUDIO_DASHBOARD_FINAL()
%ECE270_REAL_AUDIO_DASHBOARD_FINAL  Reproducible poster-ready evidence panel.
% ACOUSTIC SENTINEL | ECE270 Signals & Systems
%
% Run in MATLAB Online after running both companion validation scripts:
%   ECE270_REAL_AUDIO_VALIDATION
%   ECE270_TDOA_REAL_VALIDATION
% Then:
%   ECE270_REAL_AUDIO_DASHBOARD_FINAL
%
% This companion dashboard reads saved validation data and WAV recordings.
% It DOES NOT modify ACOUSTIC SENTINEL v2, its code, its model, or its runs.
% Requires Signal Processing Toolbox for pwelch().
%
% Scientific limitations:
%   - 'Drone Playback' is sound played through a phone/speaker, NOT a drone in flight.
%   - One WAV per sound category; NO detection accuracy claim is possible.
%   - 15%% is an illustrative feature threshold, NOT a calibrated detector.
%   - TDOA signs assume channel 1=LEFT and channel 2=RIGHT, still awaiting
%     hardware confirmation. Correlation peaks are not probabilities.
%   - Microphone spacing 14 cm was measured with a ruler, but absolute
%     source angles/distances were not logged precisely.

baseDir = fileparts(mfilename('fullpath'));
dataDir = fullfile(baseDir,'Real_Audio_Validation');
audioDir = fullfile(baseDir,'MATLAB-Handoff','recordings');

needed = {fullfile(dataDir,'Energy_Band_Comparison.csv'), ...
          fullfile(dataDir,'Persistence_At_15pct.csv'), ...
          fullfile(dataDir,'Threshold_Sensitivity.csv'), ...
          fullfile(dataDir,'Analysis_Settings_And_Features.mat'), ...
          fullfile(dataDir,'TDOA_Real_Directions.csv'), ...
          fullfile(dataDir,'TDOA_Settings_And_Curves.mat')};
for i=1:numel(needed)
    assert(isfile(needed{i}),['Missing validation file: %s\n' ...
        'First run ECE270_REAL_AUDIO_VALIDATION and ECE270_TDOA_REAL_VALIDATION.'],needed{i});
end

energy = readtable(needed{1});
persist = readtable(needed{2});
sweep = readtable(needed{3});
S = load(needed{4});
tdoa = readtable(needed{5});
C = load(needed{6});

assert(height(energy)==3 && height(persist)==3 && height(tdoa)==3, ...
    'Unexpected validation tables: rerun both validation scripts.');
assert(all([numel(S.features),numel(S.times),numel(C.curves),numel(C.lagVectors)]==3), ...
    'Feature/TDOA MAT files do not match 3 recordings.');
assert(all(isfinite(energy.WholeRecordingPercent)), ...
    'Nonfinite spectral results found.');

names = {'Drone playback','Fan','Room background'};
files = {'drone-playback-center.wav','fan-center.wav','room-background.wav'};
specF = cell(3,1); specDb = cell(3,1);
for k=1:3
    wav = fullfile(audioDir,files{k});
    assert(isfile(wav),'Missing input recording: %s',wav);
    [twoChannel,Fs] = audioread(wav);
    assert(size(twoChannel,2)==2 && Fs==16000,'Expected 16kHz stereo: %s',wav);
    mono = mean(twoChannel,2);
    mono = mono - mean(mono);
    [P,f] = pwelch(mono,hamming(1024),512,2048,Fs);
    dB = 10*log10(P+eps);
    specF{k} = f;
    specDb{k} = dB-max(dB);
end

% Color system: separate real measurements from unverified interpretations.
bg    = [0.044 0.066 0.098];
panel = [0.080 0.113 0.151];
card  = [0.101 0.145 0.188];
white = [0.927 0.957 0.976];
muted = [0.600 0.693 0.756];
gridC = [0.335 0.421 0.498];
teal  = [0.180 0.870 0.747];
blue  = [0.374 0.696 1.000];
amber = [1.000 0.698 0.345];
red   = [1.000 0.420 0.472];
colors = [blue;amber;teal];

fig = figure('Name','ECE270 | Real Audio Evidence Dashboard', ...
    'NumberTitle','off','Color',bg,'Units','pixels', ...
    'Position',[45 35 1600 950]);
set(fig,'InvertHardcopy','off');

% Header and provenance (never imply real drone flight or proven accuracy).
annotation(fig,'rectangle',[.03 .948 .94 .005], ...
    'Color',teal,'FaceColor',teal,'LineStyle','none');
localText(fig,[.035 .888 .68 .053],'ACOUSTIC SENTINEL',white,25,true,'left');
localText(fig,[.036 .857 .71 .032], ...
    'ECE270  /  REAL AUDIO VALIDATION  /  SPECTRAL FEATURES + TDOA',muted,11,false,'left');
annotation(fig,'rectangle',[.755 .889 .209 .044], ...
    'Color',teal,'FaceColor',card,'LineWidth',1);
localText(fig,[.763 .893 .192 .035], ...
    'PHONE PLAYBACK  /  PRELIMINARY',teal,9,true,'center');

% Four transparent feature cards with precise meaning.
dronePct = energy.WholeRecordingPercent(1);
fanPct = energy.WholeRecordingPercent(2);
ratio = dronePct/max(fanPct,eps);
confirmed = persist.ThreeConsecutiveCount(1);
frames = numel(S.features{1});
cardLabels = {'DRONE PLAYBACK HIGH BAND','FAN HIGH BAND', ...
    'SPECTRAL FEATURE RATIO','PERSISTENCE AT 15%'};
cardVals = {sprintf('%.2f%%',dronePct),sprintf('%.2f%%',fanPct), ...
    sprintf('%.2f x',ratio),sprintf('%d / %d frames',confirmed,frames)};
cardColors = {blue,amber,teal,teal};
cardX = [.035 .276 .517 .758];
for k=1:4
    xx = cardX(k);
    annotation(fig,'rectangle',[xx .731 .207 .107], ...
        'FaceColor',card,'Color',[.17 .24 .29],'LineWidth',.8);
    annotation(fig,'rectangle',[xx .731 .004 .107], ...
        'FaceColor',cardColors{k},'Color',cardColors{k},'LineStyle','none');
    localText(fig,[xx+.014 .788 .186 .030],cardLabels{k},muted,9,true,'left');
    localText(fig,[xx+.014 .738 .187 .053],cardVals{k},cardColors{k},20,true,'left');
end

% Compact 3 x 2 comparison layout, designed for poster export.
pos = [.049 .428 .276 .243;
       .368 .428 .276 .243;
       .688 .428 .276 .243;
       .049 .111 .276 .243;
       .368 .111 .276 .243;
       .688 .111 .276 .243];
ax = gobjects(6,1);
for k=1:6
    ax(k)=axes('Parent',fig,'Units','normalized','Position',pos(k,:), ...
        'Color',panel,'XColor',muted,'YColor',muted, ...
        'GridColor',gridC,'GridAlpha',.17,'FontName','Arial', ...
        'FontSize',9,'Box','off','Layer','top');
    grid(ax(k),'on');
end

% 1. Single sided relative PSD. Independent, normalized per recording.
hold(ax(1),'on');
h1 = gobjects(3,1);
for k=1:3
    h1(k) = plot(ax(1),specF{k},specDb{k},'Color',colors(k,:),'LineWidth',1.2);
end
xlim(ax(1),[0 6000]);
localTitle(ax(1),'01  /  RELATIVE SPECTRAL CONTENT',white);
xlabel(ax(1),'Frequency (Hz)'); ylabel(ax(1),'Relative PSD (dB)');
localLegend(ax(1),h1,names,panel,white,gridC);

% 2. Full-recording vs top-energy subset; neither is event-level accuracy.
% Keep axes styles when creating bar objects.
hold(ax(2),'on');
bars = [energy.WholeRecordingPercent,energy.Top30PctEnergyWindowsPercent];
bh = bar(ax(2),1:3,bars,'grouped');
bh(1).FaceColor=blue; bh(2).FaceColor=teal;
xticks(ax(2),1:3); xticklabels(ax(2),{'Drone','Fan','Room'});
ylabel(ax(2),'Energy fraction (%)');
localTitle(ax(2),'02  /  HIGH BAND 3500-6000 Hz',white);
localLegend(ax(2),bh,{'Whole recording','Top 30% RMS'},panel,white,gridC);

% 3. Feature stability; 15% illustrative horizontal line.
hold(ax(3),'on');
h3 = gobjects(3,1);
for k=1:3
    h3(k) = plot(ax(3),S.times{k},S.features{k},'Color',colors(k,:), ...
        'LineWidth',1.4);
end
yline(ax(3),15,'--','15% trial','Color',red,'LineWidth',1);
ylim(ax(3),[0 100]); xlim(ax(3),[0 10]);
localTitle(ax(3),'03  /  HIGH BAND OVER TIME',white);
xlabel(ax(3),'Time (s)'); ylabel(ax(3),'Energy fraction (%)');
localLegend(ax(3),h3,names,panel,white,gridC);

% 4. Measured TDOA lags; ground truth angles are NOT known.
% Keep dark axes styling in MATLAB Online after drawing bars.
hold(ax(4),'on');
bar(ax(4),1:3,tdoa.Lag_samples,'FaceColor',amber,'BarWidth',.52);
xticks(ax(4),1:3); xticklabels(ax(4),{'L recording','C recording','R recording'});
yline(ax(4),0,'-','Color',muted);
ylim(ax(4),[-7 7]);
localTitle(ax(4),'04  /  RECORDED STEREO DELAYS',white);
ylabel(ax(4),'Lag (16 kHz samples)');

% 5. Actual normalized cross-correlation curves in named active segments.
hold(ax(5),'on');
h5 = gobjects(3,1);
for k=1:3
    h5(k) = plot(ax(5),C.lagVectors{k},C.curves{k},'-o', ...
         'Color',colors(k,:),'LineWidth',1.3,'MarkerSize',3);
end
localTitle(ax(5),'05  /  ACTIVE-SEGMENT XCORR',white);
xlabel(ax(5),'Lag (samples)'); ylabel(ax(5),'Normalized correlation');
localLegend(ax(5),h5,{'Left recording','Center recording','Right recording'}, ...
    panel,white,gridC);

% 6. Threshold sweep (window counts, NOT event counts or accuracy).
hold(ax(6),'on');
Y = [sweep.DronePlayback,sweep.Fan,sweep.RoomBackground];
h6 = gobjects(3,1);
for k=1:3
    h6(k) = plot(ax(6),sweep.ThresholdPercent,Y(:,k),'-o', ...
        'Color',colors(k,:),'LineWidth',1.5,'MarkerSize',4);
end
xlim(ax(6),[4 31]); ylim(ax(6),[0 20]);
localTitle(ax(6),'06  /  3-WINDOW PERSISTENCE',white);
xlabel(ax(6),'Trial threshold (%)'); ylabel(ax(6),'Confirmed frames / 20');
localLegend(ax(6),h6,names,panel,white,gridC);

% Footer: evidence provenance and unverified calibration are always visible.
annotation(fig,'rectangle',[.035 .074 .930 .002], ...
    'FaceColor',gridC,'Color',gridC,'LineStyle','none');
localText(fig,[.039 .031 .922 .036], ...
    ['3 separate WAVs, 16 kHz stereo.  Phone-played drone sound, not flight.  ' ...
     'Trial thresholds only; no detection accuracy claim.  TDOA L/R channel mapping pending.' ], ...
    muted,9,false,'left');

% Apply the same styles to ALL plots after rendering; the MATLAB bar()
% function can otherwise reset axes properties and create white backgrounds.
for k=1:numel(ax)
    set(ax(k),'Color',panel, ...
        'XColor',white,'YColor',white, ...
        'GridColor',gridC,'GridAlpha',0.20, ...
        'FontName','Arial','FontSize',10,'Box','off');
    ax(k).Title.Color = white;
    ax(k).XLabel.Color = white;
    ax(k).YLabel.Color = white;
end

output = fullfile(dataDir,'07_Real_Audio_Evidence_Dashboard_FINAL.png');
exportgraphics(fig,output,'Resolution',300);
fprintf('\nREAL AUDIO EVIDENCE DASHBOARD CREATED\n');
fprintf('Figure saved to: %s\n',output);
fprintf('No Acoustic Sentinel v2 project files were modified.\n');
fprintf('Interpretation: preliminary recordings, not classification accuracy.\n');
end

function localText(fig,p,str,color,fontSize,bold,alignment)
if bold, weight='bold'; else, weight='normal'; end
annotation(fig,'textbox',p,'String',str,'Color',color, ...
    'FontName','Arial','FontSize',fontSize,'FontWeight',weight, ...
    'HorizontalAlignment',alignment,'VerticalAlignment','middle', ...
    'LineStyle','none','Interpreter','none');
end

function localTitle(ax,str,color)
title(ax,str,'Color',color,'FontName','Arial','FontSize',10,'FontWeight','bold');
end

function localLegend(ax,handles,labels,panel,white,gridC)
lg=legend(ax,handles,labels,'Location','best','FontSize',8);
lg.TextColor=white; lg.Color=panel; lg.EdgeColor=gridC;
end
