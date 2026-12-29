function EXPORT_ECE270_DASHBOARD(session, driveFolder)
% Publish a compact result for the external laptop dashboard.
a = session.analysis;
summary = a.summary;
result = struct('created', session.created, 'file', session.analysis.source.file, ...
    'direction', summary.estimated_direction, ...
    'angle_deg', summary.median_valid_angle_deg, ...
    'harmonic_score', summary.harmonic_band_energy_mean, ...
    'alert_fraction', summary.reference_candidate_time_fraction, ...
    'simulink_status', session.simulation.status);

preview = a.time <= 0.08;
spectrum = find(a.spectrum.frequency_Hz <= 3000);
spectrum = spectrum(unique(round(linspace(1, numel(spectrum), min(1500, numel(spectrum))))));
harmonic = a.inputs.harmonic_score_data;
if strcmp(session.simulation.status, 'PASSED')
    flag = session.simulation.logs.sim_harmonic_flag;
    flagTime = double(flag.Time(:));
    flagState = double(flag.Data(:) > 0);
else
    flagTime = a.time(:);
    flagState = double(a.reference.candidate(:));
end
transitions = find(diff(flagState) ~= 0) + 1;
flagRows = unique([1; transitions; numel(flagState)]);
% Preserve invalid bearing gaps while using the frame endpoints for plotting.
angle = a.reference.display_angle_deg(:);
angleChange = angle(2:end) ~= angle(1:end-1) & ...
    ~(isnan(angle(2:end)) & isnan(angle(1:end-1)));
angleTransitions = find(angleChange) + 1;
angleRows = unique([1; angleTransitions - 1; angleTransitions; numel(angle)]);

result.plots = struct( ...
    'waveform', [a.time(preview), a.inputs.left_data(preview,2), a.inputs.right_data(preview,2)], ...
    'filter', [a.time(preview), a.inputs.left_data(preview,2), a.filtered(preview,1)], ...
    'spectrum', [a.spectrum.frequency_Hz(spectrum), a.spectrum.amplitude(spectrum)], ...
    'harmonic', [harmonic(:,1), 100 * harmonic(:,2)], ...
    'threshold', 100 * a.config.harmonicScoreThreshold, ...
    'bearing', [a.time(angleRows), angle(angleRows)], ...
    'candidate', [flagTime(flagRows), flagState(flagRows)]);
% STEREON: deeper analysis for the dashboard (cross-correlation, spectrogram, filter response,
% envelope, harmonic tracking, TDOA quality, mic levels, Simulink checks). Never blocks the export.
try
    result.details = stereonDetails(a, session);
catch detailError
    result.details = struct('error', detailError.message);
end
folder = fullfile(driveFolder, 'DroneRecorder');
temporary = [tempname(folder) '.json'];
fid = fopen(temporary, 'w');
assert(fid >= 0, 'ECE270:DashboardExport', 'Cannot write dashboard export in %s.', folder);
try
    fprintf(fid, '%s', jsonencode(result));
catch exception
    fclose(fid);
    rethrow(exception);
end
fclose(fid);
[ok, message] = movefile(temporary, fullfile(folder, 'analysis-latest.json'), 'f');
assert(ok, 'ECE270:DashboardExport', '%s', message);
end


function D = stereonDetails(a, session)
cfg = a.config; Fs = a.Fs; N = numel(a.time); x = a.filtered;
physLag = Fs*cfg.micDistance_m/cfg.soundSpeed_mps;
maxLag = ceil(physLag)+2;
% 1) Cross-correlation of the strongest TDOA frame (same method as sentinel_tdoa:
%    normalised xcorr of first differences of the band-passed L and R channels).
d = a.directionFrames;
validIdx = find([d.valid]);
if ~isempty(validIdx)
    [~,k] = max([d(validIdx).correlation]); fr = d(validIdx(k)); src = 'strongest valid TDOA frame';
else
    [~,k] = max([d.correlation]); fr = d(k); src = 'strongest frame (no valid bearing)';
end
i0 = max(1, round(fr.start_s*Fs)+1); i1 = min(N, round(fr.end_s*Fs)+1);
dL = diff(x(i0:i1,1)); dR = diff(x(i0:i1,2));
showLag = max(maxLag, 12);
if numel(dL) > 2*showLag+2 && norm(dL)*norm(dR) > eps
    [r,lags] = xcorr(dL, dR, showLag, 'coeff');
else
    lags = -showLag:showLag; r = zeros(size(lags));
end
D.xcorr = struct('rows', [double(lags(:)), double(r(:))], 'physical_lag', physLag, ...
    'peak_lag', fr.lagSamples, 'tdoa_us', 1e6*fr.tdoa_s, 'correlation', fr.correlation, ...
    'angle_deg', fr.angle_deg, 'valid', fr.valid, 'reason', fr.reason, ...
    'frame_s', [fr.start_s, fr.end_s], 'source', src, 'min_correlation', cfg.tdoaMinCorrelation);
% 2) Spectrogram (STFT, Hann 512, hop 256) of the L+R mix, 0-4 kHz, dB re max.
nfft = 512; hop = 256; w = hann(nfft, 'periodic');
y = mean(a.audio_demeaned, 2);
starts = 1:hop:(N-nfft+1);
fbin = (0:nfft/2)'*Fs/nfft; keep = fbin <= 4000;
S = zeros(nnz(keep), numel(starts));
for k = 1:numel(starts)
    X = fft(y(starts(k):starts(k)+nfft-1).*w);
    X = X(1:nfft/2+1);
    S(:,k) = abs(X(keep)).^2;
end
db = 10*log10(S+eps); db = db - max(db(:)); db = max(db, -60);
step = max(1, ceil(numel(starts)/160)); cols = 1:step:numel(starts);
D.spectrogram = struct('t', (starts(cols)-1+nfft/2)/Fs, 'f', fbin(keep)', ...
    'db', round(db(:,cols)', 1), 'floor_db', -60);
% 3) Activity envelope vs threshold.
dec = max(1, floor(N/1500)); idx = 1:dec:N;
D.envelope = struct('rows', [a.time(idx), a.envelope(idx,1), a.envelope(idx,2)], ...
    'threshold', cfg.activityThreshold);
% 4) Band-pass filter frequency response + stability.
[H, fq] = freqz(a.sos, 1024, Fs);
[~, poles] = sos2zp(a.sos);
D.filter_response = struct('rows', [fq(:), 20*log10(abs(H(:))+eps)], 'band', cfg.filterBand_Hz(:)', ...
    'order', cfg.filterPrototypeOrder, 'sections', size(a.sos,1), 'max_pole_radius', max(abs(poles)));
% 5) Harmonic tracking per analysis frame.
h = a.harmonicFrames;
hr = [[h.end_s]', [h.candidateF0_Hz]', [h.count]', 100*[h.score]'];
if size(hr,1) > 1500, hr = hr(round(linspace(1, size(hr,1), 1500)),:); end
D.harmonics = struct('rows', hr, 'min_harmonics', cfg.minHarmonics, ...
    'f0_range', cfg.candidateF0Range_Hz(:)', 'threshold', 100*cfg.harmonicScoreThreshold);
% 6) TDOA quality per frame and why frames were rejected.
dr = [[d.end_s]', [d.correlation]', double([d.valid])', [d.angle_deg]'];
if size(dr,1) > 1500, dr = dr(round(linspace(1, size(dr,1), 1500)),:); end
[u,~,j] = unique({d.reason});
D.direction_frames = struct('rows', dr, 'min_correlation', cfg.tdoaMinCorrelation, ...
    'reasons', {u}, 'counts', accumarray(j(:),1)', 'total', numel(d));
% 7) Microphone levels every 100 ms and interaural level difference.
blk = round(0.1*Fs); nb = floor(N/blk);
rl = sqrt(mean(reshape(a.audio_demeaned(1:nb*blk,1), blk, nb).^2, 1))';
rr = sqrt(mean(reshape(a.audio_demeaned(1:nb*blk,2), blk, nb).^2, 1))';
D.levels = struct('rows', [((1:nb)'-0.5)*0.1, 20*log10(rl+eps), 20*log10(rr+eps), 20*log10((rl+eps)./(rr+eps))]);
% 8) Key numbers.
s = a.summary;
D.summary = struct('sample_rate_Hz', Fs, 'duration_s', s.duration_s, 'mic_spacing_m', cfg.micDistance_m, ...
    'sound_speed_mps', cfg.soundSpeed_mps, 'max_tdoa_us', 1e6*cfg.micDistance_m/cfg.soundSpeed_mps, ...
    'max_lag_samples', physLag, 'strongest_peak_Hz', s.strongest_peak_70_800_Hz, ...
    'valid_direction_fraction', s.valid_direction_time_fraction, ...
    'activity_fraction', s.reference_activity_time_fraction, ...
    'candidate_fraction', s.reference_candidate_time_fraction, ...
    'clipped_fraction', s.clipped_sample_fraction, 'filter_band_Hz', cfg.filterBand_Hz(:)', ...
    'rms_left', sqrt(mean(a.audio_demeaned(:,1).^2)), 'rms_right', sqrt(mean(a.audio_demeaned(:,2).^2)), ...
    'ild_db', 20*log10((sqrt(mean(a.audio_demeaned(:,1).^2))+eps)/(sqrt(mean(a.audio_demeaned(:,2).^2))+eps)));
% 9) MATLAB vs Simulink agreement.
if isfield(session.simulation, 'checks'), D.simulink = session.simulation.checks; end
end
