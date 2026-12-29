// Host test of the GENERATED C netlist: device logs + random frames vs a C port of the firmware rule.
#include <stdio.h>
#include <stdlib.h>
#include "stereon_netlist.h"
typedef struct { int conf, low, alert; } fw_t;            // LiveMonitor.h r16i.1 rule, literal port
static int fw_step(fw_t *s, int avail, float score) {
  s->conf = (avail && score >= 0.60f) ? s->conf + 1 : 0;
  if (!s->alert && s->conf >= 3) s->alert = 1;
  if (s->alert) { s->low = (!avail || score < 0.50f) ? s->low + 1 : 0; if (s->low >= 2) { s->alert = 0; s->low = 0; } }
  return s->alert;
}
static long replay(const char *fin, const char *fex, int fault_net, int fault_val, long *cmp_out) {
  FILE *fi = fopen(fin, "r"), *fe = fopen(fex, "r"); if (!fi || !fe) { perror(fin); exit(2); }
  nl_model_t m; nl_init(&m); if (fault_net >= 0) { if (fault_val) m.sa1[fault_net] = 1; else m.sa0[fault_net] = 1; }
  nl_reset(&m);
  int cmp, valid, exp; unsigned k; long bad = 0, n = 0;
  while (fscanf(fi, "%d %d %x", &cmp, &valid, &k) == 3 && fscanf(fe, "%d", &exp) == 1) {
    int got = nl_step_frame(&m, (uint8_t)valid, (uint8_t)k);
    if (cmp) { n++; if (got != exp) bad++; }
  }
  fclose(fi); fclose(fe); *cmp_out = n; return bad;
}
int main(int argc, char **argv) {
  const char *d = argc > 1 ? argv[1] : "..";
  char a[512], b[512]; long n1, n2, bad;
  snprintf(a, sizeof a, "%s/vec_in.txt", d); snprintf(b, sizeof b, "%s/vec_exp.txt", d);
  bad = replay(a, b, -1, 0, &n1); printf("C netlist vs device, development logs: %ld frames compared, %ld mismatches\n", n1, bad);
  long tot = bad;
  snprintf(a, sizeof a, "%s/hold_in.txt", d); snprintf(b, sizeof b, "%s/hold_exp.txt", d);
  bad = replay(a, b, -1, 0, &n2); printf("C netlist vs device, hold-out log:     %ld frames compared, %ld mismatches\n", n2, bad); tot += bad;
  // random frames vs the C port of the firmware rule
  srand(20261205); nl_model_t m; nl_init(&m); nl_reset(&m); fw_t f = {0, 0, 0}; long rb = 0, alerts = 0;
  static const int edge[] = {0, 1, 126, 127, 128, 129, 152, 153, 154, 155, 255};
  for (long i = 0; i < 1000000; i++) {
    int valid = (rand() % 10) != 0; int k = (rand() & 1) ? edge[rand() % 11] : (rand() & 1) ? 150 + rand() % 106 : rand() % 256;
    int g = nl_step_frame(&m, (uint8_t)valid, (uint8_t)k); int r = fw_step(&f, valid, k / 256.0f);
    alerts += r; if (g != r) rb++;
  }
  printf("C netlist vs C firmware rule, 1,000,000 random frames (%ld alert frames): %ld mismatches\n", alerts, rb); tot += rb;
  // control: a stuck-at fault on the 'hit' net must produce mismatches
  int hit = -1; for (int i = 0; i < NL_NETS; i++) if (!strcmp(NL_NET_NAME[i], "hit")) hit = i;
  snprintf(a, sizeof a, "%s/vec_in.txt", d); snprintf(b, sizeof b, "%s/vec_exp.txt", d);
  long cb = replay(a, b, hit, 0, &n1); printf("CONTROL hit stuck-at-0: %ld mismatches (must be > 0)\n", cb);
  return (tot == 0 && cb > 0) ? 0 : 1;
}
