// Host test of NetlistShadow.h exactly as the firmware calls it (float score, firmware rule alongside).
#include <stdlib.h>
#include "RollingRecorder_NLS/NetlistShadow.h"
static int conf = 0, low = 0, alertActive = 0;
static void fw(int avail, float score) {   // LiveMonitor.h r16i.1 lines 783-789, verbatim logic
  conf = avail && score >= 0.60f ? conf + 1 : 0;
  if (!alertActive && conf >= 3) alertActive = 1;
  if (alertActive) { low = !avail || score < 0.50f ? low + 1 : 0; if (low >= 2) { alertActive = 0; low = 0; } }
}
int main(void) {
  char reply[220]; long devBad = 0, devCmp = 0;
  const char *files[2][2] = {{"../vec_in.txt", "../vec_exp.txt"}, {"../hold_in.txt", "../hold_exp.txt"}};
  for (int f = 0; f < 2; f++) {
    FILE *fi = fopen(files[f][0], "r"), *fe = fopen(files[f][1], "r"); int c, v, e; unsigned k;
    nlShadowInit(); conf = low = alertActive = 0;
    while (fscanf(fi, "%d %d %x", &c, &v, &k) == 3 && fscanf(fe, "%d", &e) == 1) {
      float score = k / 256.0f; fw(v, score); nlShadowStep(v, score, alertActive);
      if (c) { devCmp++; if (nlStatus.alert != e) devBad++; }
    }
    fclose(fi); fclose(fe);
    nlShadowCommand("nl", reply, sizeof reply); printf("%s\n", reply);
  }
  printf("shadow netlist vs logged device alert: %ld compared, %ld mismatches\n", devCmp, devBad);
  // fault injection only touches the shadow model
  nlShadowInit(); conf = low = alertActive = 0;
  nlShadowCommand("nl fault hit 0", reply, sizeof reply); printf("%s\n", reply);
  for (int i = 0; i < 10; i++) { fw(1, 0.84f); nlShadowStep(1, 0.84f, alertActive); }
  printf("after 10 drone frames: firmware alert %d (unchanged decision), shadow alert %u, mismatches %lu, first at frame %lu\n",
         alertActive, nlStatus.alert, (unsigned long)nlStatus.mismatches, (unsigned long)nlStatus.firstMismatchFrame);
  nlShadowCommand("nl fault nosuchnet 1", reply, sizeof reply); printf("%s\n", reply);
  nlShadowCommand("nl clear", reply, sizeof reply); printf("%s\n", reply);
  char js[320]; nlShadowJson(js, sizeof js); printf("{%s}\n", js);
  return devBad == 0 && nlStatus.mismatches > 0 ? 0 : 1;
}
