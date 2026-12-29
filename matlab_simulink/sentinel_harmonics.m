function feature = sentinel_harmonics(x,Fs,cfg)
%SENTINEL_HARMONICS Harmonic concentration, not drone probability/accuracy.
% Candidate f0 = strongest local spectral peak in the configured search band.
% Score = sum of power in union of harmonic bands / analysis-band power.
% A band counts if it has sufficient energy AND peak/background contrast.
feature = struct('score',0,'count',0,'candidateF0_Hz',NaN, ...
    'valid',false,'reason','low-energy');
x = x(:);
if ~all(isfinite(x)) || sqrt(mean(x.^2))<cfg.rmsFloor, return; end
[f,~,P] = sentinel_spectrum(x,Fs);
band = f>=cfg.filterBand_Hz(1) & f<=cfg.filterBand_Hz(2);
denominator = sum(P(band));
if denominator<=eps, return; end
peaks = false(size(P));
peaks(2:end-1) = P(2:end-1)>P(1:end-2) & P(2:end-1)>=P(3:end);
candidates = find(peaks & f>=cfg.candidateF0Range_Hz(1) & f<=cfg.candidateF0Range_Hz(2));
if isempty(candidates), feature.reason='no-candidate-peak'; return; end
[~,k] = max(P(candidates));
f0 = f(candidates(k));
mask = false(size(P));
background = max(median(P(band)),eps);
halfWidth = max(cfg.harmonicHalfWidth_Hz,1.5*(f(2)-f(1)));
count = 0;
for harmonic = 1:cfg.maxHarmonics
    center = harmonic*f0;
    if center>cfg.filterBand_Hz(2), break; end
    selected = band & abs(f-center)<=halfWidth;
    mask = mask | selected; % union prevents double counting
    if any(selected) && sum(P(selected))/denominator>=cfg.minHarmonicEnergyFraction && ...
            max(P(selected))/background>=cfg.minHarmonicPeakToMedian
        count = count+1;
    end
end
feature.score = sum(P(mask))/denominator;
feature.count = count;
feature.candidateF0_Hz = f0;
feature.valid = true;
feature.reason = 'computed';
end
