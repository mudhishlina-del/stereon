# Poster figures from measured data (arch.json, toggles.json, fault_classes.json) - no typed numbers
import json, matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
A = json.load(open('arch/arch.json')); T = json.load(open('arch/toggles.json')); F = json.load(open('arch/fault_classes.json'))
order = ['rtl_binary', 'rtl_gray', 'rtl_onehot', 'kmap_min', 'kmap_safe', 'kmap_gray_safe']
lab = {'rtl_binary': 'Binary\nRTL', 'rtl_gray': 'Gray\nFINAL', 'rtl_onehot': 'One-hot', 'kmap_min': 'K-map\nunsafe', 'kmap_safe': 'K-map\nsafe', 'kmap_gray_safe': 'Gray\nK-map'}
B, LB, R, TX = '#257de0', '#b9d5f5', '#d9412b', '#191919'
fig, ax = plt.subplots(1, 4, figsize=(17, 4.6))
def bars(a, vals, title, fmt='{}'):
    cols = [B if n == 'rtl_gray' else LB for n in order]
    a.bar(range(6), vals, color=cols, width=.7); a.set_xticks(range(6)); a.set_xticklabels([lab[n] for n in order], fontsize=7.5)
    for i, v in enumerate(vals): a.text(i, v, fmt.format(v), ha='center', va='bottom', fontsize=9, color=TX)
    a.set_title(title, fontsize=10, loc='left', color=TX); [a.spines[s].set_visible(False) for s in ('top', 'right')]; a.grid(axis='y', color='#e5e5e5'); a.set_axisbelow(True)
bars(ax[0], [A[n]['gates'] for n in order], 'Gates (2-input AND/OR + NOT)')
bars(ax[1], [T[n]['ff_toggles'] for n in order], 'Flip-flop toggles on 17,868 recorded frames')
bars(ax[2], [F[n]['register_outputs']['redundant'] for n in order], 'Redundant (untestable) faults')
sp = [A[n]['illegal_codes_with_spurious_alert'] for n in order]
ax[3].bar(range(6), sp, color=[R if v else LB for v in sp], width=.7); ax[3].set_xticks(range(6)); ax[3].set_xticklabels([lab[n] for n in order], fontsize=7.5)
for i, v in enumerate(sp): ax[3].text(i, v, str(v), ha='center', va='bottom', fontsize=9)
ax[3].set_title('Unused state codes that raise a FALSE alert', fontsize=10, loc='left'); [ax[3].spines[s].set_visible(False) for s in ('top', 'right')]; ax[3].set_ylim(0, 3.5)
fig.suptitle('Same alert rule, six implementations, one Yosys script. All six are proven equal to the official RTL. Dark bar = final design.', fontsize=11, color=TX)
plt.tight_layout(rect=(0, 0, 1, .9)); plt.savefig('poster/arch_compare.png', dpi=170)
print('ok')
