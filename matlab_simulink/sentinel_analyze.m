function a = sentinel_analyze(audio,Fs,cfg,source)
%SENTINEL_ANALYZE Complete raw-audio -> features -> reference outputs pipeline.
% Features become available at WINDOW END. No first-result backfill, linear
% feature interpolation, or base-workspace inputs are used.
validateattributes(Fs,{'numeric'},{'scalar','real','finite','positive'});
validateattributes(audio,{'numeric'},{'2d','real','finite','nonempty'});
assert(size(audio,2)==2,'ECE270:Stereo','Audio must have exactly two synchronized channels.');
assert(Fs>2*cfg.filterBand_Hz(2),'ECE270:SampleRate', ...
    'Fs must exceed %.0f Hz for this filter.',2*cfg.filterBand_Hz(2));
minimum = round((cfg.filterWarmup_s+max(cfg.tdoaWindow_s,cfg.harmonicWindow_s))*Fs);
assert(size(audio,1)>=minimum,'ECE270:Duration', ...
    'Use at least %.3f seconds for the configured warmup and windows.',minimum/Fs);
audio = double(audio);
time = (0:size(audio,1)-1)'/Fs;
raw = audio-mean(audio,1);
% SOS cascade improves conditioning at different input sample rates. Only
% butter/zp2sos (Signal Processing Toolbox) and base MATLAB filter are needed.
[z,p,k] = butter(cfg.filterPrototypeOrder,cfg.filterBand_Hz/(Fs/2),'bandpass');
[sos,gain] = zp2sos(z,p,k);
sos(1,1:3) = gain*sos(1,1:3);
filtered = raw;
for section = 1:size(sos,1)
    sos(section,:) = sos(section,:)/sos(section,4);
    filtered = filter(sos(section,1:3),sos(section,4:6),filtered);
end
alpha = 1-exp(-1/(Fs*cfg.envelopeTimeConstant_s));
envelope = filter(alpha,[1,-(1-alpha)],abs(filtered));
warmup = round(cfg.filterWarmup_s*Fs);
hLength = round(cfg.harmonicWindow_s*Fs);
hStarts = (warmup+1):max(1,round(cfg.harmonicHop_s*Fs)):(size(raw,1)-hLength+1);
hEnds = hStarts+hLength-1;
h = repmat(struct('start_s',0,'end_s',0,'score',0,'count',0, ...
    'candidateF0_Hz',NaN,'valid',false,'reason',''),numel(hStarts),1);
for frame = 1:numel(hStarts)
    indices = hStarts(frame):hEnds(frame);
    f = sentinel_harmonics(filtered(indices,1),Fs,cfg);
    if mean(abs(audio(indices,1))>=0.999)>cfg.maxClippedFraction
        f.valid=false; f.reason='clipping';
    end
    h(frame) = struct('start_s',time(indices(1)),'end_s',time(indices(end)), ...
        'score',f.score,'count',f.count,'candidateF0_Hz',f.candidateF0_Hz, ...
        'valid',f.valid,'reason',f.reason);
end
dLength = round(cfg.tdoaWindow_s*Fs);
dStarts = (warmup+1):max(1,round(cfg.tdoaHop_s*Fs)):(size(raw,1)-dLength+1);
dEnds = dStarts+dLength-1;
template = sentinel_tdoa(zeros(dLength,2),Fs,cfg);
template.start_s=0; template.end_s=0;
d = repmat(template,numel(dStarts),1);
for frame = 1:numel(dStarts)
    indices = dStarts(frame):dEnds(frame);
    estimate = sentinel_tdoa(filtered(indices,:),Fs,cfg);
    if any(mean(abs(audio(indices,:))>=0.999,1)>cfg.maxClippedFraction)
        estimate.valid=false; estimate.angle_deg=NaN; estimate.reason='clipping';
    end
    estimate.start_s=time(indices(1)); estimate.end_s=time(indices(end));
    d(frame)=estimate;
end
N = size(raw,1);
score = holdFrames(N,hEnds,[h.score],0);
count = holdFrames(N,hEnds,[h.count],0);
hValid = logical(holdFrames(N,hEnds,[h.valid],0));
dValid = logical(holdFrames(N,dEnds,[d.valid],0));
safeAngles = [d.angle_deg]; safeAngles(~[d.valid])=0;
angle = holdFrames(N,dEnds,safeAngles,0);
activity = envelope(:,1)>cfg.activityThreshold;
candidate = activity & hValid & score>cfg.harmonicScoreThreshold & count>=cfg.minHarmonics;
% Angle is localized coherent SOUND, independent of any source identity.
% Zero in the Simulink transport is a sentinel: direction_valid is required.
displayAngle = angle; displayAngle(~dValid)=NaN;
validAngles = [d([d.valid]).angle_deg];
if isempty(validAngles)
    representativeAngle=NaN; direction='UNRELIABLE';
else
    representativeAngle=median(validAngles);
    if abs(representativeAngle)<cfg.centerHalfWidth_deg
        direction='CENTER';
    elseif representativeAngle>0
        direction='RIGHT';
    else
        direction='LEFT';
    end
end
[fHz,amplitude] = sentinel_spectrum(filtered(:,1),Fs);
search = fHz>=70 & fHz<=min(800,Fs/2);
searchIndices=find(search); [peakAmp,ix]=max(amplitude(search));
if isempty(ix) || peakAmp<=eps, peakHz=NaN; else, peakHz=fHz(searchIndices(ix)); end
summary = struct('data_type',source.label,'sample_rate_Hz',Fs, ...
    'duration_s',N/Fs,'mic_spacing_m',cfg.micDistance_m, ...
    'strongest_peak_70_800_Hz',peakHz, ...
    'harmonic_band_energy_mean',mean([h([h.valid]).score]), ...
    'median_valid_angle_deg',representativeAngle,'estimated_direction',direction, ...
    'valid_direction_time_fraction',mean(dValid), ...
    'reference_activity_time_fraction',mean(activity), ...
    'reference_candidate_time_fraction',mean(candidate), ...
    'clipped_sample_fraction',mean(abs(audio(:))>=0.999), ...
    'classification_accuracy',[]);
a = struct('source',source,'config',cfg,'Fs',Fs,'time',time,'audio_original',audio, ...
    'audio_demeaned',raw,'filtered',filtered,'sos',sos,'alpha',alpha, ...
    'envelope',envelope,'harmonicFrames',h,'directionFrames',d, ...
    'spectrum',struct('frequency_Hz',fHz,'amplitude',amplitude), ...
    'summary',summary);
a.inputs = struct('left_data',[time,raw(:,1)],'right_data',[time,raw(:,2)], ...
    'harmonic_score_data',[time,score],'harmonic_count_data',[time,count], ...
    'harmonic_valid_data',[time,double(hValid)],'tdoa_angle_data',[time,angle], ...
    'tdoa_valid_data',[time,double(dValid)]);
a.reference = struct('activity',activity,'candidate',candidate, ...
    'direction',angle,'direction_valid',dValid,'display_angle_deg',displayAngle);
end

function values = holdFrames(N,ends,frameValues,initialValue)
values = repmat(initialValue,N,1);
for k = 1:numel(ends)
    if k<numel(ends), last=ends(k+1)-1; else, last=N; end
    values(ends(k):last) = frameValues(k);
end
end
