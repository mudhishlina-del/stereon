function estimate = sentinel_tdoa(x,Fs,cfg)
%SENTINEL_TDOA Normalized correlation of first differences; positive=L later.
% Guard lags support peak interpolation/out-of-range rejection. No clipping
% of impossible delay into a plausible +/-90 degree answer is performed.
estimate = struct('angle_deg',NaN,'valid',false,'reason','low-energy', ...
    'lagSamples',NaN,'tdoa_s',NaN,'correlation',0,'curvature',0,'normalizedCurvature',0, ...
    'competingPeakGap',0);
if ~all(isfinite(x(:))) || any(sqrt(mean(x.^2,1))<cfg.rmsFloor), return; end
dL = diff(x(:,1)); dR = diff(x(:,2));
if norm(dL)*norm(dR)<=eps, return; end
physicalLimit = Fs*cfg.micDistance_m/cfg.soundSpeed_mps;
maxLag = ceil(physicalLimit)+2;
if size(x,1)<=2*maxLag+2, estimate.reason='insufficient-samples'; return; end
[r,lags] = xcorr(dL,dR,maxLag,'coeff');
r = r(:); lags = lags(:);
if ~all(isfinite(r)), estimate.reason='undefined-correlation'; return; end
[peak,idx] = max(r);
estimate.correlation = peak;
if peak<cfg.tdoaMinCorrelation, estimate.reason='low-correlation'; return; end
if idx==1 || idx==numel(r), estimate.reason='search-edge-peak'; return; end
denominator = r(idx-1)-2*peak+r(idx+1);
estimate.curvature = -denominator/2;
estimate.normalizedCurvature = estimate.curvature*(Fs/cfg.tdoaCurvatureReferenceFs_Hz)^2;
if denominator>=0, estimate.reason='flat-peak'; return; end
offset = 0.5*(r(idx-1)-r(idx+1))/denominator;
if ~isfinite(offset) || abs(offset)>0.5+1e-9
    estimate.reason='unstable-interpolation'; return;
end
estimate.lagSamples = double(lags(idx))+offset;
estimate.tdoa_s = estimate.lagSamples/Fs;
[angle,physical] = sentinel_lag_to_angle(estimate.lagSamples,Fs,cfg);
if ~physical, estimate.reason='nonphysical-delay'; return; end
if estimate.normalizedCurvature<cfg.tdoaMinCurvature
    estimate.reason='broad-or-tonal-peak'; return;
end
local = false(size(r));
local(2:end-1) = r(2:end-1)>r(1:end-2) & r(2:end-1)>=r(3:end);
competitors = local & abs(lags)<=ceil(physicalLimit) & abs(lags-lags(idx))>1;
if any(competitors)
    gap = peak-max(r(competitors));
else
    gap = peak;
end
estimate.competingPeakGap = gap;
if gap<cfg.tdoaMinCompetingPeakGap, estimate.reason='ambiguous-peaks'; return; end
estimate.valid = true;
estimate.angle_deg = angle;
estimate.reason = 'valid';
end
