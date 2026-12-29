function [audio,Fs,source] = sentinel_synthetic(caseName,cfg,seed)
%SENTINEL_SYNTHETIC Synthetic fixtures only; never experimental validation.
% For a positive angle, L receives later than R. Uses a local RNG stream.
if nargin < 3, seed = 27; end
Fs = cfg.syntheticFs_Hz;
t = (0:round(cfg.syntheticDuration_s*Fs)-1)'/Fs;
stream = RandStream('mt19937ar','Seed',seed);
texture = filter(ones(1,4)/4,1,randn(stream,numel(t),1));
s = (0.55*sin(2*pi*215*t)+0.25*sin(2*pi*430*t)+ ...
    0.12*sin(2*pi*645*t)+0.19*texture).*(0.82+0.12*sin(2*pi*3*t));
angle = NaN;
switch lower(char(caseName))
    case {'right','left','center'}
        switch lower(char(caseName))
            case 'right', angle = 30;
            case 'left', angle = -30;
            case 'center', angle = 0;
        end
        tau = cfg.micDistance_m/cfg.soundSpeed_mps*sind(angle);
        audio = 0.7*[interp1(t,s,t-tau/2,'linear',0), ...
            interp1(t,s,t+tau/2,'linear',0)] + 0.012*randn(stream,numel(t),2);
    case 'silence'
        audio = zeros(numel(t),2);
    case 'noise'
        audio = 0.04*randn(stream,numel(t),2);
    case 'fan_single_tone'
        fan = 0.30*sin(2*pi*180*t);
        audio = [fan,fan]+0.001*randn(stream,numel(t),2);
    case 'fan_harmonic_confuser'
        % Intentionally overlaps the drone-like spectral model. A candidate
        % here is a documented confounder, not a regression-test failure.
        fan = 0.35*sin(2*pi*180*t)+0.20*sin(2*pi*360*t)+ ...
            0.12*sin(2*pi*540*t)+0.04*texture;
        audio = [fan,fan]+0.002*randn(stream,numel(t),2);
    case 'impossible_delay'
        delay = ceil(3*Fs*cfg.micDistance_m/cfg.soundSpeed_mps);
        audio = 0.7*[[zeros(delay,1);s(1:end-delay)],s];
    otherwise
        error('ECE270:SyntheticCase','Unknown synthetic case: %s',caseName);
end
source = struct('kind','synthetic','label','SYNTHETIC - NOT HARDWARE DATA', ...
    'caseName',char(caseName),'seed',seed,'expectedAngle_deg',angle, ...
    'hardwareValidated',false,'file','');
end
