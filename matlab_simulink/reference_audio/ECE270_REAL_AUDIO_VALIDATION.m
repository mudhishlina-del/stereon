%% ECE270 REAL AUDIO VALIDATION - standalone reproducible analysis
% Acoustic Sentinel | Source: recorded stereo WAV files from MATLAB-Handoff
% This script is exploratory validation, NOT measured drone-detection accuracy.
% Drone playback was played from a speaker/phone; no flying drone is claimed.
% Inputs: three 10-second stereo WAVs, 16 kHz nominal.
% Requirements: MATLAB with Signal Processing Toolbox (pwelch).
% Run from any current folder; original Acoustic Sentinel v2 files are unchanged.

clearvars;
close all;
clc;

baseDir = fileparts(mfilename('fullpath'));
audioDir = fullfile(baseDir,'MATLAB-Handoff','recordings');
outDir = fullfile(baseDir,'Real_Audio_Validation');
assert(isfolder(audioDir),'Missing audio folder: %s',audioDir);
if ~isfolder(outDir), mkdir(outDir); end

fileNames = {'drone-playback-center.wav','fan-center.wav','room-background.wav'};
labels = ["Drone Playback";"Fan";"Room Background"];
thresholds = [5;10;15;20;25;30];  % Exploratory sweep, not calibrated detection limits
chosenThreshold = 15;
frameSeconds = 0.5;
psdWindow = hamming(1024);
psdOverlap = 512;
psdNfft = 2048;
highBandHz = [3500 6000];
referenceBandHz = [100 6000];
nSources = numel(fileNames);

fullRatio = nan(nSources,1);
activeRatio = nan(nSources,1);
confirmedCount = zeros(numel(thresholds),nSources);
singleCount = zeros(nSources,1);
threeConsecutiveCount = zeros(nSources,1);
features = cell(nSources,1);
times = cell(nSources,1);
rmsTrace = cell(nSources,1);
frequency = cell(nSources,1);
relativePowerDb = cell(nSources,1);

for k = 1:nSources
    p = fullfile(audioDir,fileNames{k});
    assert(isfile(p),'Missing WAV: %s',p);
    [stereo,Fs] = audioread(p);
    assert(size(stereo,2)==2,'Expected stereo recording: %s',fileNames{k});
    assert(Fs==16000,'Expected Fs = 16000 Hz in %s',fileNames{k});

    % Same mono mix used for all previous exploratory comparisons.
    % This is NOT the two-channel TDOA analysis.
    signal = mean(stereo,2);
    signal = signal - mean(signal);

    [pFull,f] = pwelch(signal,psdWindow,psdOverlap,psdNfft,Fs);
    total = f>=referenceBandHz(1) & f<=referenceBandHz(2);
    high = f>=highBandHz(1) & f<=highBandHz(2);
    fullRatio(k) = 100*sum(pFull(high))/max(sum(pFull(total)),eps);
    frequency{k} = f;
    relativePowerDb{k} = 10*log10(pFull+eps) - max(10*log10(pFull+eps));

    frameSize = round(frameSeconds*Fs);
    n = floor(numel(signal)/frameSize);
    assert(n>=3,'Recording too short: %s',fileNames{k});
    frames = reshape(signal(1:n*frameSize),frameSize,n);
    rmsValues = sqrt(mean(frames.^2,1));
    rmsTrace{k} = rmsValues(:);
    times{k} = ((1:n)'-0.5)*frameSeconds;

    % Top 30% RMS windows: exploratory high-energy subset, not ground-truth activity.
    [~,order] = sort(rmsValues,'descend');
    selected = order(1:ceil(0.30*n));
    [pActive,~] = pwelch(frames(:,selected),psdWindow,psdOverlap,psdNfft,Fs);
    pActive = mean(pActive,2);
    activeRatio(k) = 100*sum(pActive(high))/max(sum(pActive(total)),eps);

    % Consistent 0.5-second non-overlapping windows for time evolution.
    feature = nan(n,1);
    for j = 1:n
        s = frames(:,j) - mean(frames(:,j));
        [pFrame,~] = pwelch(s,psdWindow,psdOverlap,psdNfft,Fs);
        feature(j) = 100*sum(pFrame(high))/max(sum(pFrame(total)),eps);
    end
    features{k} = feature;

    % 3 successive positive frames, counted only on the 3rd and later frame.
    for a = 1:numel(thresholds)
        candidate = feature > thresholds(a);
        confirmed = filter(ones(3,1),1,double(candidate))>=3;
        confirmedCount(a,k) = sum(confirmed);
    end
    candidate = feature > chosenThreshold;
    confirmed = filter(ones(3,1),1,double(candidate))>=3;
    singleCount(k) = sum(candidate);
    threeConsecutiveCount(k) = sum(confirmed);
end

% Tables (all results depend on these three specific recordings).
energyTable = table(labels,fullRatio,activeRatio, ...
    'VariableNames',{'Sound','WholeRecordingPercent','Top30PctEnergyWindowsPercent'});
persistenceTable = table(labels,singleCount,threeConsecutiveCount, ...
    'VariableNames',{'Sound','SingleWindowCount','ThreeConsecutiveCount'});
sweepTable = table(thresholds,confirmedCount(:,1),confirmedCount(:,2),confirmedCount(:,3), ...
    'VariableNames',{'ThresholdPercent','DronePlayback','Fan','RoomBackground'});
writetable(energyTable,fullfile(outDir,'Energy_Band_Comparison.csv'));
writetable(persistenceTable,fullfile(outDir,'Persistence_At_15pct.csv'));
writetable(sweepTable,fullfile(outDir,'Threshold_Sensitivity.csv'));
save(fullfile(outDir,'Analysis_Settings_And_Features.mat'), ...
    'fileNames','labels','features','times','rmsTrace', ...
    'thresholds','chosenThreshold','frameSeconds', ...
    'highBandHz','referenceBandHz','psdWindow','psdOverlap','psdNfft');

% Plot 1: whole-recording relative power spectra.
fig1 = figure('Color','w','Name','Spectral comparison'); hold on;
for k = 1:nSources
    plot(frequency{k},relativePowerDb{k},'LineWidth',1.25);
end
xlim([0 6000]); xlabel('Frequency (Hz)'); ylabel('Relative PSD (dB)');
title('Recorded Audio - Relative Spectral Comparison');
legend(cellstr(labels),'Location','best'); grid on; hold off;
exportgraphics(fig1,fullfile(outDir,'01_Spectral_Comparison.png'),'Resolution',300);

% Plot 2: sound level in quarter-second-free half-second windows.
fig2 = figure('Color','w','Name','Audio activity');
tiledlayout(3,1);
for k = 1:nSources
    nexttile;
    plot(times{k},rmsTrace{k},'-o','LineWidth',1.2,'MarkerSize',3);
    ylabel('RMS'); title(labels(k)); grid on;
    xlim([0 numel(rmsTrace{k})*frameSeconds]);
end
xlabel('Time (s)'); sgtitle('Recorded Audio - RMS Activity (0.5 s Windows)');
exportgraphics(fig2,fullfile(outDir,'02_RMS_Activity.png'),'Resolution',300);

% Plot 3: feature over time.
fig3 = figure('Color','w','Name','Spectral feature stability'); hold on;
for k = 1:nSources
    plot(times{k},features{k},'-o','LineWidth',1.4,'MarkerSize',4);
end
yline(chosenThreshold,'--','Illustrative 15% threshold');
xlabel('Time (s)'); ylabel('High-band PSD fraction (%)');
title('Spectral Feature Stability - 0.5 s Windows');
legend([cellstr(labels);{'Illustrative threshold'}],'Location','best');
ylim([0 100]); grid on; hold off;
exportgraphics(fig3,fullfile(outDir,'03_Spectral_Feature_Stability.png'),'Resolution',300);

% Plot 4: sensitivity to a range of candidate thresholds.
fig4 = figure('Color','w','Name','Threshold sensitivity');
plot(thresholds,confirmedCount,'-o','LineWidth',1.6,'MarkerSize',5);
xlabel('Illustrative Threshold (%)'); ylabel('Confirmed 0.5 s Windows (count)');
title('Threshold Sensitivity - 3 Consecutive Windows');
legend(cellstr(labels),'Location','best'); grid on;
exportgraphics(fig4,fullfile(outDir,'04_Threshold_Sensitivity.png'),'Resolution',300);

fprintf('\nREAL AUDIO VALIDATION COMPLETED\n');
disp('Full vs high-energy subset:'); disp(energyTable);
disp('Persistence (15 percent):'); disp(persistenceTable);
disp('Threshold sensitivity:'); disp(sweepTable);
fprintf('Outputs saved in: %s\n',outDir);
fprintf('LIMITATION: One recording per source; drone sound is speaker playback. Not detection accuracy.\n');
