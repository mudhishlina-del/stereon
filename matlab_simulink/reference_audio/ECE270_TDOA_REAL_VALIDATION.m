%% ECE270 TDOA REAL VALIDATION - reproducible stereo direction analysis
% ACOUSTIC SENTINEL | independent companion to ECE270_REAL_AUDIO_VALIDATION.m
% Input: synchronized two-channel WAVs supplied by the hardware team.
% Source naming and active sections are taken from MATLAB-Handoff/README.md.
% The README calls direction-14cm-up.wav a LEFT recording.
% Assumptions: microphone 1 = LEFT, microphone 2 = RIGHT, spacing 0.14 m.
% Sign convention used HERE: xcorr(LEFT,RIGHT):
%   negative lag -> source on LEFT; positive lag -> source on RIGHT.
% Different cross-correlation argument orders reverse the lag sign.
% These measurements are preliminary: source distance/angle were not logged
% precisely, and peak correlation is NOT a confidence probability.
% MATLAB + Signal Processing Toolbox (xcorr), tested algorithmically outside MATLAB.
% Writes a separate results folder; does not modify Acoustic Sentinel v2.

clearvars;
clc;

baseDir = fileparts(mfilename('fullpath'));
audioDir = fullfile(baseDir,'MATLAB-Handoff','recordings');
outDir = fullfile(baseDir,'Real_Audio_Validation');
assert(isfolder(audioDir), 'Audio folder not found: %s', audioDir);
if ~isfolder(outDir), mkdir(outDir); end

fileNames = {'direction-14cm-up.wav'; ...
             'direction-14cm-center.wav'; ...
             'direction-14cm-right.wav'};
knownPositions = {'Left';'Center';'Right'};
activeStart_s = [7.5; 4.1; 1.4];
activeEnd_s = [9.9; 5.9; 3.3];
micSpacing_m = 0.14;
soundSpeed_mps = 343;

n = numel(fileNames);
lagSamples = zeros(n,1);
delay_us = zeros(n,1);
estAngle_deg = zeros(n,1);
peakCorrelation = zeros(n,1);
physicallyValid = false(n,1);
sampleRate_Hz = zeros(n,1);
curves = cell(n,1);
lagVectors = cell(n,1);

for k = 1:n
    filePath = fullfile(audioDir,fileNames{k});
    assert(isfile(filePath),'Missing WAV file: %s',filePath);
    [audio,Fs] = audioread(filePath);
    assert(size(audio,2)==2,'Expected 2 channels: %s',fileNames{k});
    assert(Fs==16000,'Expected 16000 Hz: %s',fileNames{k});
    sampleRate_Hz(k) = Fs;

    % Preserve the exact active-window indexing used in the original checks.
    a = round(activeStart_s(k)*Fs);
    b = round(activeEnd_s(k)*Fs);
    assert(a>=1 && b<=size(audio,1) && a<b, ...
        'Invalid active window for %s',fileNames{k});
    section = audio(a:b,:);

    % Physical maximum magnitude of delay (samples). The ceil searches an
    % extra bin near the boundary. An impossible result is flagged, not hidden.
    maxPhysicalSamples = micSpacing_m/soundSpeed_mps*Fs;
    maxLag = ceil(maxPhysicalSamples);
    [xc,lags] = xcorr(section(:,1),section(:,2),maxLag,'coeff');
    [peak,idx] = max(xc);
    lag = lags(idx);

    lagSamples(k) = lag;
    delay_us(k) = lag/Fs*1e6;
    peakCorrelation(k) = peak;
    physicallyValid(k) = abs(lag)<=maxPhysicalSamples+0.5;

    % Broadside far-field estimate (+ = RIGHT, - = LEFT).
    % Do not represent this preliminary estimate as measured angular accuracy.
    argument = (lag/Fs)*soundSpeed_mps/micSpacing_m;
    estAngle_deg(k) = asind(max(-1,min(1,argument)));
    curves{k} = xc;
    lagVectors{k} = lags;
end

resultTable = table(string(knownPositions),string(fileNames), ...
    activeStart_s,activeEnd_s,lagSamples,delay_us,estAngle_deg, ...
    peakCorrelation,physicallyValid,sampleRate_Hz, ...
    'VariableNames',{'RecordedPosition','AudioFile','Start_s','End_s', ...
    'Lag_samples','Delay_us','EstimatedAngle_deg_RightPositive', ...
    'PeakNormalizedCorrelation','PhysicallyPlausible','SampleRate_Hz'});

writetable(resultTable,fullfile(outDir,'TDOA_Real_Directions.csv'));
save(fullfile(outDir,'TDOA_Settings_And_Curves.mat'), ...
    'fileNames','knownPositions','activeStart_s','activeEnd_s', ...
    'micSpacing_m','soundSpeed_mps','lagVectors','curves','resultTable');

fig = figure('Color','w','Name','Real stereo TDOA validation', ...
    'Position',[100 100 850 730]);
tiledlayout(2,1,'TileSpacing','compact');
nexttile;
bar(1:n,lagSamples);
xticks(1:n); xticklabels(knownPositions);
ylabel('Estimated delay (samples)');
title('Measured TDOA from Stereo Recordings (Right = Positive)');
yline(0,'k-'); grid on;
ylim([-7 7]);

nexttile; hold on;
for k = 1:n
    plot(lagVectors{k},curves{k},'-o','LineWidth',1.3, ...
        'MarkerSize',3);
end
xlabel('Lag (samples)');
ylabel('Normalized cross-correlation');
title('Active-Interval Cross-Correlation');
legend(knownPositions,'Location','best');
grid on; hold off;

exportgraphics(fig,fullfile(outDir,'05_TDOA_Real_Directions.png'), ...
    'Resolution',300);

fprintf('\nTDOA REAL AUDIO VALIDATION COMPLETED\n');
disp(resultTable(:,{'RecordedPosition','Lag_samples','Delay_us', ...
    'EstimatedAngle_deg_RightPositive','PeakNormalizedCorrelation'}));
fprintf('Output saved to: %s\n',outDir);
fprintf('NOTE: Direction signs depend on channel order. This script uses RIGHT positive.\n');
fprintf('NOTE: Correlation peaks do not prove localization accuracy.\n');
