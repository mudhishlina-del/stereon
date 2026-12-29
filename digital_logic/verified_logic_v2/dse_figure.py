import json, matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
D = json.load(open('dse.json')); B, LB, TX, T2 = '#257de0', '#b9d5f5', '#191919', '#666666'
fig, axs = plt.subplots(1, 3, figsize=(13, 4.2))
def bars(ax, labels, vals, chosen, title, ylab):
    c = [B if l == chosen else LB for l in labels]
    ax.bar(range(len(vals)), vals, color=c, width=0.7)
    ax.set_xticks(range(len(vals))); ax.set_xticklabels(labels, fontsize=9, color=TX)
    for i, v in enumerate(vals): ax.text(i, v, str(v), ha='center', va='bottom', fontsize=9, color=TX)
    ax.set_title(title, fontsize=10, color=TX, loc='left'); ax.set_ylabel(ylab, fontsize=9, color=T2)
    for s in ('top', 'right'): ax.spines[s].set_visible(False)
    ax.grid(axis='y', color='#e5e5e5'); ax.set_axisbelow(True)
g = D['sweep_confirmations']
bars(axs[0], ['N=%d' % r['N'] for r in g], [r['retriggers_within10s'] for r in g], 'N=3', 'Re-alerts within 10 s of an alert ending', 'count')
bars(axs[1], ['N=%d' % r['N'] for r in g], [r['episodes'] for r in g], 'N=3', 'Alert episodes (all sessions)', 'count')
h = [r for r in D['sweep_release'] if r['M'] in (1, 2)]
lab = ['%.2f/%d' % (r['t_off'], r['M']) for r in h]
bars(axs[2], lab, [r['short_episodes_lt5s'] for r in h], '0.50/2', 'Alerts shorter than 5 s, by release (threshold / frames)', 'count')
axs[2].tick_params(axis='x', labelrotation=45)
fig.suptitle('Alert-rule sweep on %d recorded device frames (%.1f h, 9 sessions incl. hold-out). Dark bar = current setting.\n'
             'Unlabelled data: these are counts of alert behaviour (stability), NOT false-alarm or detection rates.' % (D['frames'], D['hours']), fontsize=10, color=TX)
plt.tight_layout(rect=(0, 0, 1, 0.88)); plt.savefig('stereon_dse.png', dpi=150); print('ok')
