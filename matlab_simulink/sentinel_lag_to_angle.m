function [angle_deg,valid] = sentinel_lag_to_angle(lagSamples,Fs,cfg)
%SENTINEL_LAG_TO_ANGLE Reject impossible delays BEFORE the inverse sine.
ratio = cfg.soundSpeed_mps*lagSamples/(Fs*cfg.micDistance_m);
valid = isfinite(ratio) && abs(ratio)<=1;
angle_deg = NaN;
if valid, angle_deg = asind(ratio); end
end
