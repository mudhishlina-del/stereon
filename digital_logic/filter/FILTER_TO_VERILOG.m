function FILTER_TO_VERILOG()
%FILTER_TO_VERILOG  Deema's band-pass filter -> fixed point -> the numbers inside stereon_bpf.v
%   Lina + Claude, 4 Dec 2026 (Digital Logic exhibition).
%
%   1. Designs the filter EXACTLY like sentinel_analyze.m (Deema's code, read only).
%   2. Rounds the coefficients to Q2.12 and checks them against the ROM inside stereon_bpf.v.
%   3. Runs the fixed-point filter in MATLAB with integer arithmetic, on the same test input the
%      Verilog testbench uses, and compares every sample with bpf_exp.hex (what the Verilog must output).
%   4. Measures how close fixed point is to Deema's floating-point filter, and plots both responses.
%
%   Run it from this folder:  >> FILTER_TO_VERILOG

here  = fileparts(mfilename('fullpath'));
deema = fullfile(here, '..', '..', 'STEREON_EXHIBITION_FINAL', 'matlab_simulink');
assert(isfolder(deema), 'Deema''s MATLAB folder not found: %s', deema);
addpath(deema);                                     % only to read sentinel_config; nothing is changed
cfg = sentinel_config();
Fs  = 16000;  CB = 12;  EX = 8;                     % Q2.12 coefficients, 8 extra signal bits

% ---------------- 1) Deema's design (copied line for line from sentinel_analyze.m) ----------------
[z, p, k]  = butter(cfg.filterPrototypeOrder, cfg.filterBand_Hz/(Fs/2), 'bandpass');
[sos, gain] = zp2sos(z, p, k);
sos(1,1:3) = gain*sos(1,1:3);
for s = 1:size(sos,1), sos(s,:) = sos(s,:)/sos(s,4); end
fprintf('\nDeema''s filter: Butterworth band-pass %g-%g Hz, prototype order %d, Fs %d Hz -> %d sections\n', ...
        cfg.filterBand_Hz, cfg.filterPrototypeOrder, Fs, size(sos,1));

% ---------------- 2) fixed point: Q2.12 ----------------
G  = round(sos(1,1)*2^CB);
A1 = round(sos(:,5)*2^CB)';  A2 = round(sos(:,6)*2^CB)';
NB = round(sos(:,2)./sos(:,1))';                    % middle numerator term (+2 or -2)
romG = 231; romA1 = [-1018 -1213 -7889 -8069]; romA2 = [236 1930 3800 3979]; romNB = [2 2 -2 -2];
fprintf('\n  section   b (numerator)        a1 (Q2.12)   a2 (Q2.12)   pole radius\n');
for s = 1:size(sos,1)
    fprintf('    %d      [1 %+d 1]%s   %7d      %7d       %.4f\n', s, NB(s), ...
        ternary(s==1, sprintf(' x %d/4096', G), '           '), A1(s), A2(s), max(abs(roots(sos(s,4:6)))));
end
ok = isequal(G, romG) && isequal(A1, romA1) && isequal(A2, romA2) && isequal(NB, romNB);
fprintf('  numbers in stereon_bpf.v ROM ........ %s\n', pass(ok));

% ---------------- 3) integer model on the testbench input ----------------
x   = readhex(fullfile(here, 'bpf_in.hex'), 16);
yexp = readhex(fullfile(here, 'bpf_exp.hex'), 28);
y   = fixed_filter(x, G, A1, A2, NB, CB, EX);
bad = sum(y ~= yexp);
fprintf('  MATLAB fixed point = Verilog expected  %s  (%d samples, %d mismatches)\n', pass(bad == 0), numel(x), bad);

% ---------------- 4) fixed point vs Deema's floating-point filter ----------------
ref = x;  for s = 1:size(sos,1), ref = filter(sos(s,1:3), sos(s,4:6), ref); end
part = 1601:32000;                                  % the BetaFPV hover part of the test input
err  = y(part)/2^EX - ref(part);
snr  = 10*log10(sum(ref(part).^2)/sum(err.^2));
fprintf('  fixed point vs floating point ........ %.1f dB SNR on the real drone recording\n', snr);

try   % the figure is a bonus: never let plotting stop the checks above
    f = logspace(log10(20), log10(7999), 600);
    Hf = ones(size(f)); Hq = ones(size(f)); zz = exp(1i*2*pi*f/Fs);
    for s = 1:size(sos,1)
        bq = [1 NB(s) 1]*(s==1)*G/2^CB + [1 NB(s) 1]*(s>1);
        Hf = Hf .* polyval(sos(s,1:3), zz) ./ polyval(sos(s,4:6), zz);
        Hq = Hq .* polyval(bq, zz) ./ polyval([1 A1(s)/2^CB A2(s)/2^CB], zz);
    end
    fig = figure('Name', 'Deema''s filter: floating point vs hardware', 'Color', 'w');
    semilogx(f, 20*log10(abs(Hf)), 'LineWidth', 2); hold on;
    semilogx(f, 20*log10(abs(Hq)), '--', 'LineWidth', 1.5);
    xline(cfg.filterBand_Hz(1), ':'); xline(cfg.filterBand_Hz(2), ':');
    grid on; ylim([-80 5]); xlabel('Frequency (Hz)'); ylabel('Gain (dB)');
    legend('Deema (MATLAB, double)', 'stereon\_bpf.v (Q2.12 + 8 bits)', 'Location', 'south');
    title(sprintf('Band-pass %g-%g Hz: hardware vs MATLAB, %.0f dB SNR', cfg.filterBand_Hz, snr));
    exportgraphics(fig, fullfile(here, 'bpf_response.png'), 'Resolution', 150);
    fprintf('  figure saved ......................... bpf_response.png\n\n');
catch e
    fprintf('  (figure skipped: %s)\n\n', e.message);
end
end

function y = fixed_filter(x, G, A1, A2, NB, CB, EX)
% exactly what the hardware does: integers, adds, one multiply at a time, round half up
h1 = zeros(1,5); h2 = zeros(1,5); y = zeros(size(x));
for n = 1:numel(x)
    v = x(n)*2^EX;
    for s = 1:4
        num = v + NB(s)*h1(s) + h2(s);
        if s == 1, acc = G*num; else, acc = num*2^CB; end
        acc = acc - A1(s)*h1(s+1) - A2(s)*h2(s+1);
        out = floor((acc + 2^(CB-1)) / 2^CB);     % = (acc + 2048) >>> 12 in Verilog
        h2(s) = h1(s); h1(s) = v; v = out;
    end
    h2(5) = h1(5); h1(5) = v; y(n) = v;
end
end

function v = readhex(file, bits)
t = regexp(fileread(file), '[0-9a-fA-F]+', 'match')';
v = hex2dec(t);  v(v >= 2^(bits-1)) = v(v >= 2^(bits-1)) - 2^bits;   % two's complement
end
function s = pass(ok), if ok, s = 'MATCH'; else, s = 'DIFFERENT'; end, end
function out = ternary(c, a, b), if c, out = a; else, out = b; end, end
