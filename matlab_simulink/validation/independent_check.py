"""Independent Python numerical checks. This does NOT execute MATLAB/Simulink.

Requires Python, NumPy, SciPy. MATLAB Online needs none of these dependencies.
Configuration is shared; implementation and random-number generator differ.
"""
from __future__ import annotations
import argparse
import io
import json
import zipfile
from pathlib import Path
import numpy as np
from scipy import signal
from scipy.io import loadmat


def synthetic(case, c, fs=None, seed=27):
    fs = fs or c['syntheticFs_Hz']
    t = np.arange(round(c['syntheticDuration_s'] * fs)) / fs
    rng = np.random.default_rng(seed)
    texture = signal.lfilter(np.ones(4) / 4, [1], rng.standard_normal(len(t)))
    s = (.55*np.sin(2*np.pi*215*t) + .25*np.sin(2*np.pi*430*t)
         + .12*np.sin(2*np.pi*645*t) + .19*texture) * (.82+.12*np.sin(2*np.pi*3*t))
    if case in ('left', 'center', 'right'):
        angle = {'left': -30, 'center': 0, 'right': 30}[case]
        tau = c['micDistance_m']/c['soundSpeed_mps']*np.sin(np.deg2rad(angle))
        x = .7*np.column_stack((np.interp(t-tau/2, t, s, left=0, right=0),
                               np.interp(t+tau/2, t, s, left=0, right=0)))
        return x+.012*rng.standard_normal(x.shape), fs
    if case == 'silence':
        return np.zeros((len(t), 2)), fs
    if case == 'noise':
        return .04*rng.standard_normal((len(t), 2)), fs
    if case == 'fan_single_tone':
        s = .3*np.sin(2*np.pi*180*t)
        return np.column_stack((s, s))+.001*rng.standard_normal((len(t), 2)), fs
    if case == 'fan_harmonic_confuser':
        s = .35*np.sin(2*np.pi*180*t)+.2*np.sin(2*np.pi*360*t)+.12*np.sin(2*np.pi*540*t)+.04*texture
        return np.column_stack((s, s))+.002*rng.standard_normal((len(t), 2)), fs
    if case == 'impossible_delay':
        delay = int(np.ceil(3*fs*c['micDistance_m']/c['soundSpeed_mps']))
        return .7*np.column_stack((np.r_[np.zeros(delay), s[:-delay]], s)), fs
    raise ValueError(case)


def spectrum(x, fs, nfft=None):
    n = len(x)
    nfft = nfft or 2**int(np.ceil(np.log2(n)))
    w = signal.windows.hann(n, sym=False)
    X = np.fft.rfft((x-np.mean(x))*w, nfft)
    A = 2*abs(X)/sum(w)
    P = 2*abs(X)**2
    A[0] /= 2
    P[0] /= 2
    if nfft % 2 == 0:
        A[-1] /= 2
        P[-1] /= 2
    return np.fft.rfftfreq(nfft, 1/fs), A, P


def harmonics(x, fs, c):
    if np.sqrt(np.mean(x*x)) < c['rmsFloor']:
        return 0., 0, False
    f, _, p = spectrum(x, fs)
    band = (f >= c['filterBand_Hz'][0]) & (f <= c['filterBand_Hz'][1])
    den = sum(p[band])
    peaks = np.r_[False, (p[1:-1] > p[:-2]) & (p[1:-1] >= p[2:]), False]
    candidates = np.where(peaks & (f >= c['candidateF0Range_Hz'][0]) & (f <= c['candidateF0Range_Hz'][1]))[0]
    if den <= np.finfo(float).eps or not len(candidates):
        return 0., 0, False
    f0 = f[candidates[np.argmax(p[candidates])]]
    mask = np.zeros_like(band)
    background = max(np.median(p[band]), np.finfo(float).eps)
    width = max(c['harmonicHalfWidth_Hz'], 1.5*(f[1]-f[0]))
    count = 0
    for h in range(1, c['maxHarmonics']+1):
        if h*f0 > c['filterBand_Hz'][1]:
            break
        chosen = band & (abs(f-h*f0) <= width)
        mask |= chosen
        if np.any(chosen) and sum(p[chosen])/den >= c['minHarmonicEnergyFraction'] and max(p[chosen])/background >= c['minHarmonicPeakToMedian']:
            count += 1
    return sum(p[mask])/den, count, True


def lag_to_angle(lag, fs, c):
    ratio = c['soundSpeed_mps']*lag/(fs*c['micDistance_m'])
    return float(np.rad2deg(np.arcsin(ratio))) if np.isfinite(ratio) and abs(ratio) <= 1 else None


def tdoa(x, fs, c):
    result = {'valid': False, 'angle_deg': None, 'reason': 'low-energy'}
    if np.any(np.sqrt(np.mean(x*x, axis=0)) < c['rmsFloor']):
        return result
    dl, dr = np.diff(x, axis=0).T
    den = np.sqrt(sum(dl*dl)*sum(dr*dr))
    if den <= np.finfo(float).eps:
        return result
    physical = fs*c['micDistance_m']/c['soundSpeed_mps']
    ml = int(np.ceil(physical))+2
    lags = np.arange(-ml, ml+1)
    r = signal.correlate(dl, dr, mode='full', method='fft')[len(dl)-1-ml:len(dl)+ml]/den
    ix = int(np.argmax(r))
    peak = float(r[ix])
    result['correlation'] = peak
    if peak < c['tdoaMinCorrelation']:
        result['reason'] = 'low-correlation'
        return result
    if ix in (0, len(r)-1):
        result['reason'] = 'search-edge-peak'
        return result
    curvature_den = r[ix-1]-2*peak+r[ix+1]
    if curvature_den >= 0:
        result['reason'] = 'flat-peak'
        return result
    offset = .5*(r[ix-1]-r[ix+1])/curvature_den
    if abs(offset) > .5+1e-9:
        result['reason'] = 'unstable-interpolation'
        return result
    lag = lags[ix]+offset
    angle = lag_to_angle(lag, fs, c)
    if angle is None:
        result['reason'] = 'nonphysical-delay'
        return result
    curvature = -.5*curvature_den*(fs/c['tdoaCurvatureReferenceFs_Hz'])**2
    if curvature < c['tdoaMinCurvature']:
        result['reason'] = 'broad-or-tonal-peak'
        return result
    local = np.r_[False, (r[1:-1] > r[:-2]) & (r[1:-1] >= r[2:]), False]
    competing = local & (abs(lags) <= np.ceil(physical)) & (abs(lags-lags[ix]) > 1)
    gap = peak-max(r[competing]) if np.any(competing) else peak
    if gap < c['tdoaMinCompetingPeakGap']:
        result['reason'] = 'ambiguous-peaks'
        return result
    result.update(valid=True, angle_deg=angle, reason='valid')
    return result


def analyze(x, fs, c):
    if x.ndim != 2 or x.shape[1] != 2 or not np.all(np.isfinite(x)):
        raise ValueError('Stereo finite input required')
    raw = x-x.mean(axis=0)
    sos = signal.butter(c['filterPrototypeOrder'], c['filterBand_Hz'], btype='bandpass', fs=fs, output='sos')
    y = signal.sosfilt(sos, raw, axis=0)
    alpha = 1-np.exp(-1/(fs*c['envelopeTimeConstant_s']))
    env = signal.lfilter([alpha], [1, -(1-alpha)], abs(y), axis=0)
    warm = round(c['filterWarmup_s']*fs)
    score = np.zeros(len(y)); count = np.zeros(len(y)); hvalid = np.zeros(len(y), bool)
    lh = round(c['harmonicWindow_s']*fs); hh = round(c['harmonicHop_s']*fs)
    hs = range(warm, len(y)-lh+1, hh)
    hframes = []
    for st in hs:
        sc, ct, valid = harmonics(y[st:st+lh, 0], fs, c)
        if np.mean(abs(x[st:st+lh, 0]) >= .999) > c['maxClippedFraction']:
            valid = False
        end = st+lh-1
        last = min(end+hh, len(y)) if st+hh+lh <= len(y) else len(y)
        score[end:last] = sc; count[end:last] = ct; hvalid[end:last] = valid
        hframes.append((end/fs, sc, ct, valid))
    ld = round(c['tdoaWindow_s']*fs); hd = round(c['tdoaHop_s']*fs)
    dframes = []
    for st in range(warm, len(y)-ld+1, hd):
        est = tdoa(y[st:st+ld], fs, c)
        if np.any(np.mean(abs(x[st:st+ld]) >= .999, axis=0) > c['maxClippedFraction']):
            est.update(valid=False, angle_deg=None, reason='clipping')
        est['end_s'] = (st+ld-1)/fs
        dframes.append(est)
    activity = env[:, 0] > c['activityThreshold']
    candidate = activity & hvalid & (score > c['harmonicScoreThreshold']) & (count >= c['minHarmonics'])
    return {'filtered': y, 'sos': sos, 'raw': raw, 'envelope': env, 'score': score,
            'candidate': candidate, 'direction': dframes, 'harmonics': hframes}


def direct_form_ii(sos, x):
    y = x.copy()
    for b0, b1, b2, a0, a1, a2 in sos:
        states = np.zeros((2, x.shape[1])); out = np.zeros_like(y)
        for n in range(len(y)):
            v = (y[n]-a1*states[0]-a2*states[1])/a0
            out[n] = b0*v+b1*states[0]+b2*states[1]
            states[1] = states[0]; states[0] = v
        y = out
    return y


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--project', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--source-zip', type=Path)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    c = json.loads((args.project/'config/default_config.json').read_text())
    checks = []
    def check(name, passed, details):
        checks.append({'name': name, 'passed': bool(passed), 'details': details})
    for case in ['left', 'center', 'right', 'silence', 'noise', 'fan_single_tone', 'fan_harmonic_confuser', 'impossible_delay']:
        x, fs = synthetic(case, c); a = analyze(x, fs, c)
        angles = [d['angle_deg'] for d in a['direction'] if d['valid']]
        median = float(np.median(angles)) if angles else None
        if case in ('left', 'center', 'right'):
            target = {'left': -30, 'center': 0, 'right': 30}[case]
            ok = len(angles) >= 3 and abs(median-target) < 3 and np.any(a['candidate'])
        elif case == 'fan_harmonic_confuser':
            ok = np.all(np.isfinite(a['score']))  # explicitly NOT fan rejection
        else:
            ok = not angles and (case == 'impossible_delay' or not np.any(a['candidate']))
        check(case, ok, {'median_synthetic_angle_deg': median,
                         'valid_windows': len(angles), 'candidate_present': bool(np.any(a['candidate'])),
                         'reasons': sorted(set(d['reason'] for d in a['direction']))})
    x, fs = synthetic('right', c)
    a = analyze(x[:, ::-1], fs, c)
    angles = [d['angle_deg'] for d in a['direction'] if d['valid']]
    check('channel_swap', bool(angles) and abs(np.median(angles)+30) < 3, 'Sign reverses')
    x, fs = synthetic('left', c, fs=48000); a = analyze(x, fs, c)
    angles = [d['angle_deg'] for d in a['direction'] if d['valid']]
    check('48000_Hz', bool(angles) and abs(np.median(angles)+30) < 3, {'valid_windows': len(angles), 'angles_deg': angles})
    fs = 16000; n = 8192; t = np.arange(n)/fs
    f, A, _ = spectrum(.7*np.sin(2*np.pi*(110*fs/n)*t), fs, n)
    check('FFT_analytic_amplitude', abs(max(A)-.7) < 1e-6 and f[np.argmax(A)] == 110*fs/n, float(max(A)))
    x, fs = synthetic('right', c); a = analyze(x, fs, c)
    manual = direct_form_ii(a['sos'], a['raw'])
    error = float(np.max(abs(manual-a['filtered'])))
    check('core_Simulink_filter_recurrence_reference', error < 1e-7, {'max_abs_error': error, 'actual_Simulink_executed': False})
    clipped = analyze(np.clip(8*x, -1, 1), fs, c)
    check('clipping_validity', not any(d['valid'] for d in clipped['direction']), 'Severe clipping rejected')
    dead = x.copy(); dead[:, 1] = 0
    check('dead_microphone', not any(d['valid'] for d in analyze(dead, fs, c)['direction']), 'Dead right channel rejected')
    tone = .3*np.sin(2*np.pi*2800*np.arange(len(x))/fs)
    periodic = analyze(np.column_stack((tone, tone)), fs, c)
    check('periodic_ambiguity', not any(d['valid'] for d in periodic['direction']),
          sorted(set(d['reason'] for d in periodic['direction'])))
    first = round(a['harmonics'][0][0]*fs)
    check('no_future_feature_backfill', not np.any(a['score'][:first]), {'first_harmonic_availability_s': first/fs})
    for name, bad in [('mono', x[:, :1]), ('nonfinite', x.copy())]:
        if name == 'nonfinite': bad[0, 0] = np.nan
        try:
            analyze(bad, fs, c); rejected = False
        except ValueError:
            rejected = True
        check('reject_'+name, rejected, 'Malformed input rejected')
    limit = fs*c['micDistance_m']/c['soundSpeed_mps']
    inside = lag_to_angle(limit*np.sin(np.deg2rad(80)), fs, c)
    outside = lag_to_angle(1.01*limit, fs, c)
    check('physical_bound', abs(inside-80) < 1e-10 and outside is None,
          {'known_inside_angle_deg': inside, 'outside_angle': outside})
    if args.source_zip:
        with zipfile.ZipFile(args.source_zip) as z:
            m = loadmat(io.BytesIO(z.read('Drone_ECE270_FastStart/ECE270_Model_Inputs.mat')), simplify_cells=True)
        est = tdoa(m['filtered'], 1/m['sim_Ts'], c)
        error = abs(est['angle_deg']-m['results']['estimated_angle_deg']) if est['valid'] else None
        check('archived_sample_TDOA_crosscheck', error is not None and error < 1e-8, {'angle_difference_deg': error})
    report = {'scope': 'Independent Python numerical/specification checks; NOT MATLAB or Simulink execution; NOT real measurements or detection accuracy',
              'matlab_online_execution': 'PENDING', 'real_audio_validation': 'NOT_PERFORMED',
              'all_checks_passed': all(c['passed'] for c in checks), 'checks': checks}
    result = json.dumps(report, indent=2, allow_nan=False)
    print(result)
    if args.output: args.output.write_text(result+'\n', encoding='utf-8')
    raise SystemExit(0 if report['all_checks_passed'] else 1)


if __name__ == '__main__':
    main()
