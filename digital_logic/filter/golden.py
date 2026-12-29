# Fixed-point golden model of Deema's filter (sentinel_analyze.m: butter(4,[100 3500]/(Fs/2),'bandpass') -> zp2sos, gain in section 1)
# exactly as the Verilog computes it. Coefficients Q2.12 (CB=12), signal carries EX=8 extra fraction bits.
import numpy as np, scipy.signal as sg
FS, CB, EX = 16000, 12, 8
def design():
    z, p, k = sg.butter(4, np.array([100, 3500]) / (FS / 2), 'bandpass', output='zpk')
    sos = sg.zpk2sos(z, p, k)                      # gain folded into section 1, a0 = 1
    return sos
def quant(sos):
    g = int(round(sos[0, 0] * (1 << CB)))          # section-1 gain (b = g*[1 2 1])
    a = [(int(round(s[4] * (1 << CB))), int(round(s[5] * (1 << CB)))) for s in sos]
    nb = [int(round(s[1] / s[0])) for s in sos]     # middle numerator term: +2 or -2 (b0 = b2)
    return g, a, nb
def run(x, g, a, nb):
    """x: int array of 16-bit samples. Returns int array of the section-4 output (16+EX bit scale)."""
    st = [[0, 0] for _ in range(5)]                # st[0] = input x1,x2 ; st[i] = section i output y1,y2
    out = np.zeros(len(x), dtype=np.int64)
    for n, s in enumerate(x):
        v = int(s) << EX
        for i in range(4):
            x1, x2 = st[i]
            num = v + nb[i] * x1 + x2               # adds + one shift, no multiplier
            acc = (g * num) if i == 0 else (num << CB)
            y1, y2 = st[i + 1]
            acc -= a[i][0] * y1 + a[i][1] * y2
            y = (acc + (1 << (CB - 1))) >> CB       # round half up, arithmetic shift
            st[i] = [v, x1]
            v = y
        st[4] = [v, st[4][0]]
        out[n] = v
    return out
