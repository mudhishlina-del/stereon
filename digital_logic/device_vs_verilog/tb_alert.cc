// CXXRTL testbench: replays STEREON device frames through stereon_alert_fsm.v
#include "stereon_alert_fsm.cc"
#include <cstdio>
#include <fstream>
#include <string>
int main(int argc, char **argv) {
  cxxrtl_design::p_stereon__alert__fsm top;
  std::ifstream fi(argv[1]), fe(argv[2]), fs(argv[3]);
  auto clk = [&] { top.p_clk.set<bool>(false); top.step(); top.p_clk.set<bool>(true); top.step(); };
  top.p_rst.set<bool>(true); top.p_frame.set<bool>(false); clk(); top.p_rst.set<bool>(false); clk();
  int cmp, valid; unsigned k; int exp; std::string src; long n = 0, checked = 0, bad = 0, alerts = 0;
  std::string line; FILE *dump = argc > 4 ? fopen(argv[4], "w") : nullptr;
  while (fi >> cmp >> valid >> std::hex >> k >> std::dec && fe >> exp) {
    std::getline(fs, src);
    top.p_score.set<unsigned>(k); top.p_valid.set<bool>(valid); top.p_frame.set<bool>(true); clk();
    top.p_frame.set<bool>(false); clk();
    int got = top.p_alert.get<bool>();
    if (dump) fprintf(dump, "%d %u %u\n", got, top.p_state.get<unsigned>(), top.p_confirm.get<unsigned>());
    ++n;
    if (cmp) { ++checked; alerts += exp; if (got != exp) { if (bad < 10) printf("MISMATCH %s: score %u/256 expected alert=%d got %d\n", src.c_str(), k, exp, got); ++bad; } }
  }
  printf("vectors %ld, device frames compared %ld (alert frames %ld), mismatches %ld\n", n, checked, alerts, bad);
  return bad ? 1 : 0;
}
