function report = TEST_ECE270(cfg)
%TEST_ECE270 Software regression tests ONLY, not measured detector accuracy.
if nargin<1, cfg=sentinel_config; end
names = {'LEFT','CENTER','RIGHT','silence','independent noise', ...
    'single-tone fan','harmonic fan confounder','channel swap', ...
    'impossible physical lag','impossible delayed waveform','FFT amplitude', ...
    '48 kHz stereo','reject mono','reject nonfinite','clipping validity', ...
    'causal feature timing','input replacement','dead microphone','periodic ambiguity'};
passed=false(numel(names),1); observation=cell(numel(names),1);
for test=1:numel(names)
    try
        observation{test}=exercise(test,cfg);
        passed(test)=true;
    catch exception
        observation{test}=[exception.identifier ': ' exception.message];
    end
end
report=table(string(names(:)),passed,string(observation), ...
    'VariableNames',{'Case','Passed','Observation'});
end

function message = exercise(test,cfg)
switch test
    case {1,2,3}
        cases={'left','center','right'};
        [x,Fs,source]=sentinel_synthetic(cases{test},cfg);
        a=sentinel_analyze(x,Fs,cfg,source);
        angles=[a.directionFrames([a.directionFrames.valid]).angle_deg];
        assert(numel(angles)>=3 && abs(median(angles)-source.expectedAngle_deg)<3, ...
            'ECE270:Test','Known synthetic direction not recovered within 3 degrees.');
        assert(any(a.reference.candidate),'ECE270:Test','Harmonic fixture did not yield a candidate.');
        message=sprintf('Synthetic median %.3f deg; target %.1f; tolerance 3 deg.', ...
            median(angles),source.expectedAngle_deg);
    case {4,5,6}
        cases={'silence','noise','fan_single_tone'};
        [x,Fs,s]=sentinel_synthetic(cases{test-3},cfg);
        a=sentinel_analyze(x,Fs,cfg,s);
        assert(~any(a.reference.candidate),'ECE270:Test','Unexpected candidate in negative fixture.');
        assert(~any([a.directionFrames.valid]),'ECE270:Test','Unreliable direction accepted.');
        message='Synthetic negative fixture: no candidate and no valid direction.';
    case 7
        [x,Fs,s]=sentinel_synthetic('fan_harmonic_confuser',cfg);
        a=sentinel_analyze(x,Fs,cfg,s);
        assert(all(isfinite(a.inputs.harmonic_score_data(:))),'ECE270:Test','Nonfinite feature.');
        message=sprintf(['Confounder exercised; candidate=%d. No fan/drone discrimination ' ...
            'claim is asserted by this test.'],any(a.reference.candidate));
    case 8
        [x,Fs,s]=sentinel_synthetic('right',cfg);
        a=sentinel_analyze(x(:,[2 1]),Fs,cfg,s);
        assert(abs(a.summary.median_valid_angle_deg+30)<3,'ECE270:Test','Channel swap sign failed.');
        message='Swapping channels reverses direction sign.';
    case 9
        Fs=cfg.syntheticFs_Hz;
        [angle,valid]=sentinel_lag_to_angle(1.01*Fs*cfg.micDistance_m/cfg.soundSpeed_mps,Fs,cfg);
        assert(~valid && isnan(angle),'ECE270:Test','Impossible lag was clamped/accepted.');
        message='Impossible delay rejected before arcsine.';
    case 10
        [x,Fs,s]=sentinel_synthetic('impossible_delay',cfg);
        a=sentinel_analyze(x,Fs,cfg,s);
        assert(~any([a.directionFrames.valid]),'ECE270:Test','Impossible-delay fixture accepted.');
        message='Out-of-geometry delayed fixture has no valid direction.';
    case 11
        Fs=16000; N=8192; t=(0:N-1)'/Fs;
        x=0.7*sin(2*pi*(110*Fs/N)*t);
        [f,A]=sentinel_spectrum(x,Fs,N);
        [amplitude,index]=max(A);
        assert(abs(amplitude-0.7)<1e-6 && abs(f(index)-110*Fs/N)<1e-9, ...
            'ECE270:Test','FFT coherent amplitude/frequency scaling failed.');
        message='Bin-centered tone amplitude/frequency match analytical values.';
    case 12
        cfg.syntheticFs_Hz=48000;
        [x,Fs,s]=sentinel_synthetic('left',cfg);
        a=sentinel_analyze(x,Fs,cfg,s);
        assert(abs(a.summary.median_valid_angle_deg+30)<3,'ECE270:Test','48 kHz direction failed.');
        assert(a.inputs.left_data(2,1)==1/48000,'ECE270:Test','Sample interval did not update.');
        message='48 kHz filter and geometry updated from the input Fs.';
    case {13,14}
        [x,Fs,s]=sentinel_synthetic('right',cfg);
        if test==13, x=x(:,1); wanted='ECE270:Stereo'; else, x(1,1)=NaN; wanted='nonfinite'; end
        rejected=false;
        try
            sentinel_analyze(x,Fs,cfg,s);
        catch exception
            if test==13, rejected=strcmp(exception.identifier,wanted); else, rejected=true; end
        end
        assert(rejected,'ECE270:Test','Malformed input was accepted.');
        message='Malformed input rejected explicitly.';
    case 15
        [x,Fs,s]=sentinel_synthetic('right',cfg);
        x=max(-1,min(1,8*x));
        a=sentinel_analyze(x,Fs,cfg,s);
        assert(~any([a.directionFrames.valid]),'ECE270:Test','Severe clipping not rejected.');
        message='Severely clipped windows have invalid direction.';
    case 16
        [x,Fs,s]=sentinel_synthetic('right',cfg);
        a=sentinel_analyze(x,Fs,cfg,s);
        first=round(a.directionFrames(1).end_s*Fs)+1;
        assert(~any(a.reference.direction_valid(1:first-1)), ...
            'ECE270:Test','A future window result was backfilled to time zero.');
        assert(all(a.inputs.harmonic_score_data(:,2)>=0 & ...
            a.inputs.harmonic_score_data(:,2)<=1+1e-12),'ECE270:Test','Energy ratio outside [0,1].');
        message='Feature validity starts at window end; energy ratio is bounded.';
    case 17
        [x,Fs,s]=sentinel_synthetic('right',cfg); a=sentinel_analyze(x,Fs,cfg,s);
        [x,Fs,s]=sentinel_synthetic('silence',cfg); b=sentinel_analyze(x,Fs,cfg,s);
        assert(any(a.reference.candidate) && ~any(b.reference.candidate) && ...
            ~any(b.reference.direction_valid),'ECE270:Test','Stale data survived input replacement.');
        message='Different input produces new features, flags and validity.';
    case 18
        [x,Fs,s]=sentinel_synthetic('right',cfg); x(:,2)=0;
        a=sentinel_analyze(x,Fs,cfg,s);
        assert(~any([a.directionFrames.valid]),'ECE270:Test','Dead microphone accepted.');
        message='Dead second channel has no valid direction.';
    case 19
        [x,Fs,s]=sentinel_synthetic('right',cfg);
        t=(0:size(x,1)-1)'/Fs; tone=0.3*sin(2*pi*2800*t);
        a=sentinel_analyze([tone,tone],Fs,cfg,s);
        assert(~any([a.directionFrames.valid]),'ECE270:Test','Periodic ambiguity accepted.');
        message='Competing periodic correlation peaks rejected.';
end
end
