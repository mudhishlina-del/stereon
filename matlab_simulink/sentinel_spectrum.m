function [frequency_Hz,amplitude,powerSpectrum] = sentinel_spectrum(x,Fs,nfft)
%SENTINEL_SPECTRUM Hann/coherent-gain-corrected, one-sided amplitude.
% Power is windowed DFT power, not PSD or calibrated sound pressure.
x = x(:); N = numel(x);
if nargin < 3, nfft = 2^nextpow2(N); end
assert(N>=4 && nfft>=N,'ECE270:FFT','Invalid FFT/record length.');
w = hann(N,'periodic');
X = fft((x-mean(x)).*w,nfft);
K = floor(nfft/2)+1;
amplitude = 2*abs(X(1:K))/sum(w);
powerSpectrum = 2*abs(X(1:K)).^2;
amplitude(1) = amplitude(1)/2;
powerSpectrum(1) = powerSpectrum(1)/2;
if mod(nfft,2)==0
    amplitude(end) = amplitude(end)/2;
    powerSpectrum(end) = powerSpectrum(end)/2;
end
frequency_Hz = (0:K-1)'*Fs/nfft;
end
