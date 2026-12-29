# K-map figure for D2, D1, D0 (from kmaps.json, which kmaps.py derives from the state table)
import json, matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
K = json.load(open('kmaps.json')); G = ['00', '01', '11', '10']
def val(b, s, h, l):
    m = [s >> 2 & 1, s >> 1 & 1, s & 1, h, l]
    if m in K['dc']: return 'X'
    return '1' if m in K['on'][str(b)] else '0'
fig, axs = plt.subplots(3, 2, figsize=(9, 11))
for r, b in enumerate((2, 1, 0)):
    for c, s2 in enumerate((0, 1)):
        ax = axs[r][c]; ax.set_xlim(0, 5); ax.set_ylim(0, 5); ax.axis('off')
        for i, rs in enumerate(G):              # rows: S1 S0
            ax.text(0.5, 4 - i - 0.5, rs, ha='center', va='center', fontsize=11)
            for j, cl in enumerate(G):          # cols: H L
                s = s2 * 4 + int(rs, 2); h, l = int(cl[0]), int(cl[1])
                v = val(b, s, h, l)
                ax.add_patch(plt.Rectangle((1 + j, 3 - i), 1, 1, fill=True, ec='black',
                             fc={'1': '#cfe3ff', '0': 'white', 'X': '#eeeeee'}[v]))
                ax.text(1.5 + j, 3.5 - i, v, ha='center', va='center', fontsize=13, color='#555' if v == 'X' else 'black')
        for j, cl in enumerate(G): ax.text(1.5 + j, 4.3, cl, ha='center', fontsize=11)
        ax.text(0.5, 4.3, 'S1S0 \\ HL', ha='center', fontsize=9)
        ax.set_title('D%d,  S2 = %d' % (b, s2), fontsize=12)
    axs[r][0].text(0, -0.4, 'D%d = %s' % (b, K['D%d' % b].replace('~', '¬').replace('&', '·').replace('|', '+')), fontsize=11, transform=axs[r][0].transData)
fig.suptitle('STEREON alert FSM: K-maps of the next-state bits (binary encoding)\n'
             'X = don\'t care: unused codes 101, 110, 111, and H = L = 1 (cannot happen: hit needs score >= 154, low needs score < 128)', fontsize=10)
plt.tight_layout(rect=(0, 0, 1, 0.95)); plt.savefig('stereon_kmaps.png', dpi=150)
# state table
rows = K['state_table']
fig, ax = plt.subplots(figsize=(8, 5.6)); ax.axis('off')
cells = [[r['present'], r['code'], r['hit'], r['low'], r['next'], r['next_code'], int(r['present'] in ('ALERT', 'ALERT_LOW'))] for r in rows]
t = ax.table(cellText=cells, colLabels=['Present state', 'S2S1S0', 'H (hit)', 'L (low)', 'Next state', 'D2D1D0', 'alert'], loc='center', cellLoc='center')
t.auto_set_font_size(False); t.set_fontsize(9); t.scale(1, 1.25)
ax.set_title('State table (frame = 1, rst = 0; H = L = 1 never occurs). frame = 0 holds the state; rst = 1 gives IDLE.', fontsize=9)
plt.tight_layout(); plt.savefig('stereon_state_table.png', dpi=150)
print('ok')
