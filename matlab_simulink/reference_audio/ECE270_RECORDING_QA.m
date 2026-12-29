function QA = ECE270_RECORDING_QA()
%ECE270_RECORDING_QA  Inspect WAV structure, channel levels, and digital clipping.
% This is a format/signal QA test, NOT a synchronization proof or detector test.
root = fileparts(mfilename('fullpath'));
audioDir = fullfile(root,'MATLAB-Handoff','recordings');
outDir = fullfile(root,'Real_Audio_Validation');
if ~isfolder(outDir), mkdir(outDir); end
files = {'direction-14cm-up.wav';'direction-14cm-center.wav'; ...
         'direction-14cm-right.wav';'drone-playback-center.wav'; ...
         'fan-center.wav';'room-background.wav'};
n = numel(files);
Fs_Hz = nan(n,1); Duration_s = nan(n,1); Channels = zeros(n,1);
Left_Mean = nan(n,1); Right_Mean = nan(n,1);
Left_AC_RMS = nan(n,1); Right_AC_RMS = nan(n,1);
RMS_Ratio_LeftRight = nan(n,1); Peak_Abs = nan(n,1);
Possible_Clipping = false(n,1); Channels_Identical = false(n,1);
for k = 1:n
    p = fullfile(audioDir,files{k});
    assert(isfile(p),'Missing input WAV: %s',p);
    [x,fs] = audioread(p);
    Fs_Hz(k) = fs;
    Duration_s(k) = size(x,1)/fs;
    Channels(k) = size(x,2);
    assert(size(x,2)==2,'Expected stereo WAV: %s',files{k});
    assert(fs==16000,'Expected 16 kHz WAV: %s',files{k});
    Left_Mean(k)=mean(x(:,1)); Right_Mean(k)=mean(x(:,2));
    Left_AC_RMS(k)=std(x(:,1),1); Right_AC_RMS(k)=std(x(:,2),1);
    RMS_Ratio_LeftRight(k)=Left_AC_RMS(k)/max(Right_AC_RMS(k),eps);
    Peak_Abs(k)=max(abs(x),[],'all');
    Possible_Clipping(k)=any(abs(x(:))>=0.999);
    Channels_Identical(k)=isequal(x(:,1),x(:,2));
end
QA = table(string(files),Fs_Hz,Duration_s,Channels,Left_Mean, ...
    Right_Mean,Left_AC_RMS,Right_AC_RMS,RMS_Ratio_LeftRight, ...
    Peak_Abs,Possible_Clipping,Channels_Identical, ...
    'VariableNames',{'File','Fs_Hz','Duration_s','Channels','Left_Mean', ...
    'Right_Mean','Left_AC_RMS','Right_AC_RMS','RMS_Ratio_LeftRight', ...
    'Peak_Abs','Possible_Clipping','Channels_Identical'});
writetable(QA,fullfile(outDir,'00_Recording_QA.csv'));
fprintf('RECORDING QA COMPLETE | Six input files checked.\n');
fprintf('Important: two channels and no clipping do NOT prove physical L/R mapping or synchronization.\n');
disp(QA(:,{'File','Fs_Hz','Duration_s','RMS_Ratio_LeftRight','Possible_Clipping'}));
end
