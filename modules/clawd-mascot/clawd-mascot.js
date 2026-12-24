/* __AG_PLUGIN_CLAWD_MASCOT_START__ */
((ctx) => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.top !== window) return;
  if (window.location && String(window.location.protocol || '').startsWith('plugin:')) return;
  if (ctx?.config?.enabled === false) return;
  if (ctx?.modules?.customJs === false) return;

  if (typeof window.__ag_teardown_clawd_mascot_fn === 'function') {
    try { window.__ag_teardown_clawd_mascot_fn(); } catch {}
  }
  if (ctx?.modules?.clawdMascot === false || ctx?.config?.userModules?.clawdMascot === false) return;

  (function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.__agCsCrabAssets = factory();
})(typeof globalThis !== "undefined" ? globalThis : window, function () {
// Self-contained pixel crab sprite sheets (body + ink mask, 1px gutter per cell).
// Derived from dsh-claude-style MIT-licensed pixel crab sheets.
const CRAB_FRAME_MS = 80;
const CRAB_GUTTER = 1;
const CRAB_SHEETS = {
  "idle": {
    "frames": 24,
    "box": [
      24,
      20,
      24,
      16
    ],
    "still": 0
  },
  "idle-look": {
    "frames": 31,
    "box": [
      24,
      20,
      24,
      16
    ],
    "still": 0
  },
  "idle-wave": {
    "frames": 12,
    "box": [
      24,
      15,
      24,
      21
    ],
    "still": 0
  },
  "idle-laptop": {
    "frames": 43,
    "box": [
      14,
      13,
      34,
      23
    ],
    "still": 0
  },
  "thinking": {
    "frames": 48,
    "box": [
      20,
      0,
      30,
      36
    ],
    "still": 24
  },
  "typing": {
    "frames": 6,
    "box": [
      15,
      22,
      28,
      14
    ],
    "still": 0
  },
  "music": {
    "frames": 16,
    "box": [
      19,
      9,
      31,
      27
    ],
    "still": 0
  },
  "conducting": {
    "frames": 24,
    "box": [
      20,
      12,
      29,
      24
    ],
    "still": 0
  },
  "building": {
    "frames": 6,
    "box": [
      15,
      19,
      28,
      17
    ],
    "still": 0
  },
  "error": {
    "frames": 24,
    "box": [
      23,
      11,
      26,
      25
    ],
    "still": 4
  },
  "happy": {
    "frames": 32,
    "box": [
      18,
      6,
      34,
      30
    ],
    "still": 3
  },
  "notification": {
    "frames": 16,
    "box": [
      24,
      8,
      24,
      28
    ],
    "still": 0
  },
  "compacting": {
    "frames": 20,
    "box": [
      21,
      20,
      30,
      16
    ],
    "still": 3
  },
  "sleeping": {
    "frames": 32,
    "box": [
      18,
      1,
      31,
      35
    ],
    "still": 0
  },
  "waking": {
    "frames": 12,
    "box": [
      24,
      4,
      24,
      32
    ],
    "still": 11
  },
  "poke-left": {
    "frames": 10,
    "box": [
      24,
      20,
      27,
      16
    ],
    "still": 0
  },
  "poke-right": {
    "frames": 10,
    "box": [
      21,
      20,
      27,
      16
    ],
    "still": 0
  },
  "tickle": {
    "frames": 16,
    "box": [
      23,
      18,
      26,
      18
    ],
    "still": 0
  },
  "drag": {
    "frames": 8,
    "box": [
      23,
      12,
      26,
      22
    ],
    "still": 0
  }
};
const CRAB_SHEET_URLS = {
  "idle": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAAA2CAYAAAC2uRfrAAABFUlEQVR42u3b0Q2CMBQF0ItxF4dgEEdxBodgAHdgEafRf2KgttGEcs4nMdwfH33QvgSoNny6+LxdXy03vdwfQ8nv5MjZe87JMwTqrRbQOM0Zp3nzJqW/kyOntxwrELS+A7X2hqW9oxw5veVYgeBX70CAAgL7QHLkxD4QaOEABQTtzt98T1/2gMvrtT2mHDl7zbECgRYOFBAAAHESQY4cJxHARGrkyImJVMBEqhw5JlLBRiooILAPFN//5cixDwRaOFBAEBOpJhHlyDGRClo4UEAAAMRJBDly4iQCmEiNicf/5fTGRCr+cAd7IJhElCPHRCrYSAUFBPaBfP+XI8c+EGjhQAFBTKSaRJQjxwoEWjhQQAAc1xu7c9f8EJ7jugAAAABJRU5ErkJggg==",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAAA2CAYAAAC2uRfrAAAAQklEQVR42u3BMQEAAADCoPVPbQo/oAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADgZa+2AAEeru1rAAAAAElFTkSuQmCC"
  },
  "idle-look": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAABICAYAAACHkXtaAAABWElEQVR42u3d0a2CQBAF0IuxF4ugEEuxBougAHugEavRf0IUd4W4eM6nMd68l4w7MExMgGLd3Iv3y/lR86Gn661b8j45clrPOfgOgXIvC6gfxvTD+PZDlr5Pzvdy/M9+I8cJBLXXQLW94dLeUY6cveU4gWCtayBAAYE5kBw5MQcCLRyggKDe8ZP76dMecPp6aY8pR06rOU4g0MKBAgIAIJ5EkCPHkwjQ4E0Em4hytsxp9W9yAoGNVDlyYiMVDFJBAQHmQHLkmAOBFg4UEBAbqXLk2EgFLRwoIAAA4kkEOXLiSQTwG6m2EeXIGd2FAxupcuTERioYpAIKCMyB5MiJORBo4UABAbGRKkeOjVTQwoECAgAgnkSQI2fDHNdA0NpNBJuIsb25w99jdQKBjVQ5ctbLcQKBQSooIMAcSE7MgZxAoIUDBQSxkWoTUc4/5TiBQAsHCggAyjwBrb6sWuItRtIAAAAASUVORK5CYII=",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAABICAYAAACHkXtaAAAAUUlEQVR42u3BMQEAAADCoPVPbQwfoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA+BupIAAE7cW0UAAAAAElFTkSuQmCC"
  },
  "idle-wave": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAAAuCAYAAABZPJcdAAABKklEQVR42u3c0QnCMBQF0FvpLg7hrzs4gEM4g0M4gDv46xBOo1+CFIRSrTbJOX+KcEnpa9K0vgSYrHMIluN22N1fP6+P5854lj2eldMWplNA8IHeIbAUMR4FVJXST+iWxtOPqei5DlgpOVOvhHLqz+lN3TBTAW1OlyTJdb/NN35Xes7YAjWedsZjFw7y4YPUudegzytDqTnvrmxy5PR2eaDRTQSFQ7yJAJW9TOo5kBw543LMQGAJBwoIUtUu3PC5ynANOPx+6hpTjpxSc8xAYAkHCggAAAAAojNp9CqA2MaGzPgqTylthlp9LR//SLVURFur1tomLS0H90AQba3+1GaotvZZ7oncA0V3HhSQwgH3QKCtlRzMQKCAAAUE0dZKDmYgUECggADgtx5UDZHcztiwGQAAAABJRU5ErkJggg==",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAAAuCAYAAABZPJcdAAAAPElEQVR42u3BMQEAAADCoPVPbQ0PoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeDJWuAAGY/8TmAAAAAElFTkSuQmCC"
  },
  "idle-laptop": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASAAAACWCAYAAAB+Z1VcAAAFUUlEQVR42u3dMW7cRhQG4LcL3sEu3ekQKtwY0BHSBsghcgYdQoBaHSGAGhU5RDqX9imcismKELXc1ZDzZvh9gBphBf/mkI/kkDsvAgAAAAAAAAAAaN3hI3/8z5+//frI39/cPx1K/mfkaSsPDDYBtSjQ8hxLBLt9eI7bh+din5NnX3lwBQTNX0HVvkWU5/I8hy0vwUpfMsrTVp6188nTXp5jQGXZbvXk2S6PWzCaKVKjv//4Jk8neRQgqj/5WnLAvPWZteY0aubZ2/YZPnIPWfsxoTxt5enxVQCvSnyMOSCgGgWITXmb2vZRgKh+kGU50DIe8HvaPkPJkOP94tzcw/Rza280edrIk+UgMx+0/fbxFIx0O7gCvZ88bsGAMAcEAAAAAAAAkWFReiCsPBnXr8DoMTwQ3gMCulqOY8nfugWzKDmsth7Q958/IiLi7vHl0P13wfR1kkeetk44gw0E6AtWsACOC2KfW7t26eei0ALd8hCW4shTgHqboyi9BnNveRTobfOUPr7W2C5drge0dIfY6swujxOYBfKj/FOwcYOVOhPo/LmPPGuNW+vbJ/P+fG22c0/Bjlt3UyzZ4dEktrM8YRK6ZuO0m/ung506mponM146bFxdgDLuPBYVd4D1+P/Zw/5sUfrEO3RvebIdUNnm6MJ3wQASFyBVHqh6C5Z9zkVfp5x5lv47xitvnmuyjI/id9MZFUz6mgMCUIAAAAAAAAAAAAAAAACi3qL0l35pb/pt2LkFqoGwHMd7/vr966/WFzpfuyDKI488y/IMl4Z4b20PgCj9bfhpBTzXXqd0+x3AchxpZSuI8sgjzwoFyO0XEDUmoU+Lz7lGhFv3FM+Q55KJurXzTB8UfPn02XgZr5TjNbR65WP93tCSmebHa1EBmj5Gq70zZXwVIJtzZ1HjZbwyjNfg7AWE1szRTYsXBdt4sUEBWtoPbLyFK3lpdzovVfvyNdstxt3jyyHbQWW8jFc3V0Bzc1I1C2K2Ap0pj/EyXrHGi4jTqj1Xxae/X2vg5Hm9844/to/xyrp9jpdunOlGeqsSzv1+rW/B185z9/hyOP2xfYyX8bLqBQAAAAAAAAAAAAAAQOiMKo888nSSp4u2PEDoCwawegHSyE0eeeTZvDEhQNRYklUjt9B4z3gZrxqNCdG6yHhhUXqN3MJ4Ga+exsscEJD/Ckgjt9B4D+NVowBp5BYa7xkv46Uzami8Z7yMV0d5jhq5abxnvOSpNV5HjdxC4z3jZbw0JgQAAAAAAAAAAABiD215ICouCjZ+kdSbtmFBMvo82NfuNdXjKolzX1GQZz7PoHFa/3msAIgrIKqd0acFLouxlcu5Rc2Xfi7bFVTpK5Ae8yhAO7mdOHcQt3CQZy2kbHwFlG1nlqfvuZZxO33/+ePV6oVzC2P1dmXWcx6L0ncu21WD9an58BWQRm7RROO90+LT2pjVtHRbTD+31hxLz3kGZy5XPnsuPNmyZdxWa2YaPMaN7hrvRfz/KL+3E8dpYfUiosfwOLPHNS+gXZNvLPKehvXj2HIjt+mq/bTZiE+OvHnSXAFp5NbO7dd7Vxc390+Hc32dxt+P23ntW52l/aamudb697MUoT3kGTRy218eyhbEtQtFz3mOGrnJUysPHFtsVPbl0+dXPxq5zc+PvTVPprEcAAAAAAAAAAAAALHrxoT6KLWVB8JyHAAFC9Dtw/N/K+CX+Jw8oAABhDmgSsuOXpovWx6IntaELn2AZWsdC7gFAxQggMgzB5R9jsN7QBD9zgHNLT7tAAPcggEKEMBmrZn1UWorD7gCAhQgmwBQgAAAtvIvwccHNfoTUiQAAAAASUVORK5CYII=",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASAAAACWCAYAAAB+Z1VcAAAB/ElEQVR42u3dba7CIBAF0Itx/1vGBWg01SAfc07y/hOmHYH29SYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPxfNx74zs0UABoQoAEBaEC5dObh3AM2dHf4O2wszXjgvXZA03FjgRWQ5gnUWwFpSAAAeCJJPIan7r+kaEJoQHhNAg2IeKABLhpWWfm47rACYtiPmgYDwNpndFZAuMHMkQYEmtCU819zBIe/GLnyC5peHoUiN9iqN/u0cXlaQaWtWDOey9vVoWPUgKh+HtSMBwAAAAAAAAAAAAAAAAAAAAAAAACAiFRBvdQrf80F6yZpqxtMvdQrpwUTdsFpLmr1Ui+5RZHrpF7qVXFMJslFrV7qNTWYUHCaoDv1Uq+pwYSC0wTdqZd6AQAAAAAAAAAAAAAAAAAAAAAAAAAQn/REvcjpwYSC3GReqVfqJKOapAjeUy/1klkUGUrqpV5F62WSXNTqpV6CCSPITfCeep09nibILYL31Mv8qBcAAAAAAAAAAAAAAAAAAABAfIwLKJL8oPmQTx+lRxMa2Xh83Apsa4wNuWDk2PgZ2D4XTIbSOU2ov/iDpz35Snt1yQG/NUnnLThTiAwlQBPShGD1LZggt3O2Y7B1A3K+EectAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACwlgcNBdChiX3fYwAAAABJRU5ErkJggg=="
  },
  "thinking": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAADkCAYAAAB30PpGAAAHA0lEQVR42u3dMY7bOBgG0F8D3yEp000zN3DhxsA2029rwIfYM8whDGwzxRzBgJstfIjtUiancCpnDe3YlixKlMT3qkQj+BMpiSYpwYwAAAAAAAAAAAAAAAAAAAAAAAAAMqo+2/jvX3+eLv///PZRDXlQ8vPlK3t633/+iIiIP/7+pxpb/kIbSJ8XZdOLf6z5c7fo8ySkqnz5efOZr6cmOy13h1juDsn2a0t+3nwKawCe3z6qocd+8seRr+xllb3REOC4XUfK/dqSnzf/3LtoktF0P/njyK+GGINGRHz78vXhmV35+fJTTcI9egw581PNyj96DEPkPwVgDgDQAADhPYCkcj+Hlp//PQB1MM460AMAQwBAAwCYA4gbbypF/Pd8sv4cs759v1mdUr8pJX/Y/Oe3j6r+uW3zu4x9c+Zfy5tTvh4AGAIAGgAAAAAAAAAAAAAAAAAAAAAAAAAAAKB3VR/rkceV9cmb/D56/RjarGWfQun5pddBafW/GHsL1bVRatP4yCesDARpGqFUjU/u/DnXvwYACu6BPdXHGjnGPGM6htLzS6+D0uq/8cpAy90hlrtDsv3aki8/Z35ufZW/6rP7U+8GRUR8+/K11exmqi7YI9ny04xBu2Tnzj9nn2+q43Z99wa83G/s9W8OABq4d+O33c/ioIAGAIgy3gPI+Sgk92OYkvNLr/sx178eABgCABoAwBxA1J4Xnp9DXvt/1J5XnrfvN6tT1/HP89tHJT9ffpPr4V5+JHxDbuj8ude/HgAYAgAaAAAAAAAAAAAAAAAAAAAAAAAAAABgKJUqgPGpLwnedkn1uv1mdfpsifDFEOG5Cz+1fHUgP+a4OCiQpkFq6vvPH90bgK7hXVdGKT1fHcjP3gNY7g4REXHcrpPs11bp+epgHOcg9Rg8Gi4Dlqr89dxF0/AhlZ6vDsaZn7MBWu4Ovz/v8t/39nt/fUnTA2hamL5a3dLz1UHe/L5uwEcaolvlu/zbcbu+OwSphpqAaNP9ka8O5A8zB+EpAGQYWoTHgFCOsT4FsDowFGxRQutXer46GO83sB4AoAEATAIC0fy9gPpThfr2/WZ1StYApA7PXfip5asD+YYAgAYAMAcARb5BeO2Nwvp2jz8BAAAAAAAAAAAAAAAAAAAAAGAKqqarkXZd1HC/WZ26rpDLcJz/8JuALkDlV34NQLL10Uv+Bpxbj8D5n0f+wgWo/MqvBxD3VkCJiFjuDhERcdyub37orf2m+k3a9QKc2s8zO//jOv995TfuASx3h98n9PLf9/Z7f31xAT4wBh1b+Z3/x47h0fIPlb945ETcCr/823G7TtYCzuUCnEr5nf//lzt3DyyGfAxYSheoaW6KC7DLLHSp9T+W8/+osedbGmygb0Dmc/6HfAzZd74GIPMabxBeBJo/izQSlgcH9ABAD3AU+XoAoAcQjR5FXE5gfbbt2vb9ZnXab1Yn4+CY9Gu4zr8hQIztscy9C3C/WZ1ixo+llL+s8psDcAFS8PlPnW8OAPQA+n15xdiv7JeXnP8ZDgGuXRR9velW/9ym+XO5+MZWfucfAAAAAAAAAAAAAAAAAAAAAAAAoDO/lwYx3sVYItFvLbZeHjz1AeSuAPnTKfuQN8CY6yAsDAJ81iA19f3njzQNQNcD6PrzzPLz5s/1Bii9/lv3AJa7Q0REHLfrRvu9v74kPWD5w+c/evGnvgnalv3efkNqOwSpLwGWqvz13EWbA4iMa7DJz5895A3YV/mbjuX7ugG7NH7nz7v897397n0BtO4BNC3Ueb9UXTD548gvVV834CMN0a1r4PJvx+36bu+rGnIM1qYLJH88+efsR78BUx7DVOdgcp//a+X3FIDeeh8Mt3ZieAwI4zXWpwBPTg2E5cHn3gLKz/8NZKluPQBAAwCYBASiy3sB9acK9e37zeqUtAFIfQDyx5///PZR1T+3bX6q8X/p598QANAAAOYAoMg3CK+9UVjf7tErAAAAAAAAAAAAAAAAAAAAAABMQdV0NdKuixruN6tTl9VRgSjnNwE1QDCiBiDF+uhTkroBmlJ+yWUvLX8x1Rty7g0QZO0B1FdAiYhY7g4REXHcrm9+6K39ptr17toAdf155pz5JZd97vmNewDL3eH3DX3573v7vb++RIolmKbeAOWeg+iSn6Leu5DfX/7ikRvxVsDl347bdbJWcC4N0BTyP8uOjAtgyi94ZaBSG6Ax5TdtSFJ/88nvP78yDhpuErLLECBnfslln3u+tQEzr/FWWj7hRaAS5V6k0SKRhOXBAT0A9H7k6wGAHkA0n4W8nED6bNu17fvN6rTfrE7GoWAIECnfC7jXAO03q5PTDOYAZtEA5cwvuexzzTcHAHoA/b48YuwPMxsCXGsU+nrTrP65TfM1PgDwiV9RqaPvuA6c2gAAAABJRU5ErkJggg==",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAADkCAYAAAB30PpGAAAEtklEQVR42u3d0XLcKgwAUMj4/39Z97l3ko29G5BsnfPUdNoKBMiYTcMYAAAAAAAAAAAAAAAAwC3MH34/Tv65VcTPi6/vfefdtw0J8VvF1/dGff+yCYK+jgvbkZG8HRJf3/VdMsTXd333CgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADjfrcDA6PM7UBTAeCRE7Bo/Ap9ny++hq1300Wj+FX6nt2O9gsgEpOeGT97AmbGr7D4Ymy8MPSw1sttv6ps/7K3nHM4GxtZtwOHq8khrfjELw+FlG1QhW2o91856JD/ba+B8+Q2tMJW3Am4HHTK/xbHi45HgYGP5MHv+urTOQcV8z+zFt8oUADElwP5H3sPAYEGDltQ8eVA/iVAfDlomH+vAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAw3IMOo9ylnbGgDVf+zbB+eeR11YnXdp/t24p7+678m1vvLswe9IptiKbxd9xY81P/YnE7zi6qWLQIs+OnDvrd2rC7HTvjx4uc73gCXx33rAKwqg1RZS5EgQVYuQ2r2hE/TMYd8ePignhSASi3AHfFP0b9Q8JZ4GBnboo/v/l1l8Oe+WIM5jc5iT/OiwO1hKp/5um368l75emzsw3ZrwBVXsUqnQdVeSWNp7x/x4dbwdVJ3XUIF8nxqy++ap+IPD7+rkH/bdHvaoPJzfCNQM/55gp4ymv4knVxZAZ/ESOSC1UUKJTdc2AO/HsovMTXL8Ezn8bd48uB+MsdA7jbp3FbCkA8vfPF48tB7/hz0fc7GABFQHzxfz8DAIZP6gAAAAAAAAAAAAAAAAAAAAAAAAAAhksfW/wkZPMnIX6VyRcj5+LSNtc+/3FOo9DEd234m/Gv/uUVCb/ShhXXhr+TwL+8tjs7/ju53HmF/B3akFUEPo6fvfiutCEWF4H4YKHEzeN/Ouk6tqHSWIxPdwGRnPArbag4+Xe1IwpMvErjMBSA9+Ifb95Asuq2krvdgjKHW2MYbivNrrhRJBfRKL4zgAccAs43A80XX2d0eBYpiLNZ/IrjMAs8IOdd4s+bJxwAGH98iBQOnIbzHuP/aMfJAhEmYMv+G//mBaDKDiUswNY71HDAuyb+4T+GWIDGv+z4L49/nAw+TcB2/Tf+XgHKVN9pAbZ++nYtQAqgQbALEh8DgAIAAAAAAAAAAAAAAAAAAAAAAAAAAADDD7Pkm0GP5MGv0AaLXjFoP/jRtA3/L0LRML4dSNNkZy7AKFIEInkyhsVAx61fpTZkLcLM+DHynsgxcncF2fEVgOJt2F0AbIlxBlCkDV4BnAGM6jewrkh6hRtdq9wqO5vE/+km3643HIMdIQAATz4DAG50jnM4yBK/YN+N/78xl52nfJ1oQOYuQfy8+Nl9N/4bHHZa0PeTlKP4Rzni9/4Yr3P+Z5XvobAIFQH5f2j8rwEMn9QBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADj46uHwzXF8GzHyQIRCW1TgCC5AFTZoXQsQJnxO/e9VfzjYkO6viJFw/id+94m/nGyAVnb7+4FCNq+AihAufE79138QkwEfRd/ka+bf1QJAAAAAAAAAAAAAAAAAAAAAAAAAHf1H6QkiLniHO3XAAAAAElFTkSuQmCC"
  },
  "typing": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPAAAAAQCAYAAAAoEfIQAAABGElEQVR42u2aMQ6CMBSGW+MddHTjEAwuJhzB1cRDcAYOQcLKEUxYGDyEm6OeQqcm8BKiBdqK/b6kQynNT//0vZamSgHAYtG2HW758WXz/v356NWzqtVjPhRddF3oLp0VOQyAAAaAJQRwWjYqLZvR7WNBF10XuqzAABCMtW2H6/kwqV05OtiYS/dy2vc0d5utt/His3+fowhg2xNCcB9IAF8FsMyUMfBpNXABPgP/wACswL9DUtSa7SU+w8QA7t568bXtCbWlzKpWh5rE+AyzB7C8omZMN1lb1uV7pv9cE+VfdfE5rG50/8Ayew5lU/l8quE+dJOi1qbEMF58jiiAZUaU9aHntpfNs6rV3eJLN9R48TmMLgBAMN646VH1Y0D38gAAAABJRU5ErkJggg==",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPAAAAAQCAYAAAAoEfIQAAAAbElEQVR42u3YQQqAMAwEwMT//zkevQpqU9uZDxSWLCyNAAAAAAAAAGBFJQI58z9H83HVhkWSM68XOB3XEHLm87Brgzc735UzjkuJ5cw16e7OnhwwtbJp4mXMMy/lzKMCz/bBk4u+K2elBnZ1As1fL+PQKo8IAAAAAElFTkSuQmCC"
  },
  "music": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQgAAAA6CAYAAABMM8ftAAACAElEQVR42u3dsU3DQBQG4D/IO0BJxxAUNEiMQIvEEMzAEEi0jIBEQ8EQdJQwRShQUARJCM45d3G+r0rhxC/23XN8jvQnAAAAAAAAAAAAAAAArGuy7oavN5fTPjt4+3hPklzcP082LbaFGvjyeHU2TZLjw6Ne7z+5fZiMoYax60pPxpJaqEGj/L3P2efUPPa1ati3RtnpkdsfUPMnssZVrHQNp3dPSZKX6/Mi2+1qDSWafY3xsKqGzkBg0/MxO8bzr//abmw1jHV+/KtBrPuFFm1X6qrVQg0a5eLjvGofC7YrduVsoYa+TarkeRmihsnQ6wDz94p9J2fNGkqtg+x6DfO1LPucTexKDcvWQcZaQ7fuxjUXDFuoYajvtGs1zN4zWxirWXfNGvZlPFik3LIWHrV63KsxNPcUw8RgDL+g4n8QrBpENW5zWqiBxeeixm3ONms4cMoBDQIY/hbj5xOFZT9/h1xpbqEG+p2LIW6PWqhBg0CjZO8apVsMQIMAAAAAAAAAAAAAAAAAAIjw3gjvjfDeCO+N8F7hvRHeG+G9wnsR3huZrcJ7DYQI7xXeK7w3wns1SuG9wnuF9wrvFd4rvFd4r+i5CO81HoT3RnhvZJRqDMJ7TQwTI/4HEcE5wnsR3iu8F4jgHEB4r0xKmZQR3msNwsTQKI0H4b2ANQgAgG+fNBMcUhzlB04AAAAASUVORK5CYII=",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQgAAAA6CAYAAABMM8ftAAABg0lEQVR42u3dUa6DIBAF0IG4/y3TFZhqBBnknN+Xl05gQKqpNwLgRJn0uU0NkF/dcHMKGwPk1tRgLBbr1zZ5nKbUUM09FoYTb6YNYpUr5huN2RaowVfBjcfCCWLuZJQLn7FDDe4XJXXYhV01cI/ICQILg24bxO7NYXFw5yvYZ2s4XmrakmDhOKb3H6/Rc1H0Q74maCd/aw8G9e7/ZqjBRjluPHvNhX5IUsPTR209HtVlqCE61BAfqEE/bNIPblLOWVyr18Am/WCDAJwggBj2FOPpjYweN0Iy1IB+AAAAAAAAAAAAAAAAAACA6P+zXYnbECneTpVm/VUhMcj/lP95VkOVJDXlnY1XGrJtsij0XOKx8Mo5jWA8nF7j3zspJUnNqaMkrgFJblPCe13ZLVoRh2iKwYEtq9dgLOI7b7UGpzUTNDz/r3WYlAw1IJPSBiGs1cLQD/pBWKuwVv2gH0L0nrBWd+71g/BeIIT3AiG8N4S1hvBe/QAAAAAAAAAAAAAAAEBuPyoLq/pYXvbTAAAAAElFTkSuQmCC"
  },
  "conducting": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPgAAABOCAYAAAANQttjAAACyklEQVR42u3dMW7UQBgG0N+rvQOUdNtwgxRpItHQ00bKITjDHiISDcUeIVIaihyCjhJOsalWAgc2Hu+MB8+8V0G0yrfOemyP7fUXAQAAACxhGP/g++dPx9//v9sfhqXeTM3s3pedNm38CcAAB1Zo609Ar1OTHrJfDPBT0OkNjN9Iqh+/fkZExIcv315dgJrZf8tfUs1s7MHt2QpuWGTLLpVtgJPdw+318d2bt1UOfWX/mT35JNvV/WNc3T9me10K2WWzd/vDMF4ZZbeRvZ26oj3d3bz499zXpa7ka8v++vG97BVmRw83uuSaG4znCBERqYcvNbNzzIvm5sqWnSvbHJwofWVAdr1sA5zsLjmbLDtvtjvZIFwHt2W1zIR70QEDHDDAgbJz8N3+MJyu0Y2/EDE+JT/++cPt9fGS+WDN7HNfBJmaHQW+hCJbdkq2PTg4RAcMcAAAAAAAAAAAiErPZCM0m8hebbY72cAe3J4tGm7ZyFWXJPv/y96WCp6z8DWza/eCtdRJpl0k1tds0ivNJrKj9WaT0y+NiFcbQ6a+LnVFr5Xd60ZNq0ob2cPUQ8W5gyyl9aFmdol5UUrTRc1s7SLRT7PJv3qqp+4VL9l71szWD65dJHpqNul5ZTfQw/PgQ7MJEJpNNJuEZhPCM9kAAxwwwAHNJlo2ZIdmE8AhOmCAAwAAAABArPGhi70+xrb3ZSdcJgMMcMAAB6oVH/T6QPpzN/ovORc3ByfW9ESX0GyymmyfdzuftwFupS7SJhMx/zHZSz0yOnd+SrPJUtkbDR+yaffz3qS0Ljzd3Zz9xVNfN6fxoUa2Fd2GLVpvF730UOKS1oea2b20bGiyabvJxhy8c6XbZM6t5DWzS5ZMTNmQL5VtgFNkhUs5o1wzO2f+nLPopbPd6ALhOriWD8tMuFUVMMABAxzQbKLZJF+2z1uzCeAQHTDAAYB0z2IT9scyFFjwAAAAAElFTkSuQmCC",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPgAAABOCAYAAAANQttjAAAAo0lEQVR42u3csQ0AMQgAsdt/aZgiTbAXQEjcF1+kgO/N0dnXd0fkIhc5Ihe5yAEfc7PBsZsNjt1sAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMh76GbnPXQcu9ng2M22rN3BodsdkYtc5AAAAAAAAAAAAAAAAAAAAABAXjOxOzh0kSNykYscAAAA8L/B7uDQ7Y7IRS5yAAAAAAAAAAAAAAAAAAAA3lplfUe5Pt/2RwAAAABJRU5ErkJggg=="
  },
  "building": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPAAAAATCAYAAACuhYC+AAABKElEQVR42u2auw3CMBCGbcQOUNJliBQ0SBmBFokhmCFDREqbEZDSpGAIOkqYAipLiaUIOQ+fkvs+KYUdW398lzs/ZGMAAAAAAAAAdGBDOzxv529I+9fn3SlnZWOHfCi66M6hu3Q25DAAAhgAlhDAaVGbtKgHvx8KuujOocsMDABibEM7PK6nUe/NTAcbU+neL8eO5mG3X/V4pfwraWd1ARx6QgjLAv+uOID9TKmBf7PBmpD0ryY7swcGgPF74JgkeWU1LfO0jRciBXD71kusZY/U0i4rGysRPJJLWQn/StlZXQD7V9Sc0d1s4Zf9dq7/VD8outPq4l+le2A/e/ZlU79+rMFj6CZ5Zd2jYbzYWVEA+xnRL/fVh142z8rGtp9YuoxXly4AgBg/qXNR9fkdSJ8AAAAASUVORK5CYII=",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPAAAAATCAYAAACuhYC+AAAAjklEQVR42u3bQQ7DIBADQOj//+z+oVVJWc/ckSU2TnKAtYBr7S/W5mCWXLm/zr3S69Amf7pGrtwTuTVf4MiVOygXAAAAAAAAJostMF/W1SexUvRgpbBI8eKYW+CtxKNztxL3/GqlILMxt22+SqxMSqzE68rLDHngsHgeOpDelts2X7eRhj9Yjblt8wX4P29Y2kfb/t4nFwAAAABJRU5ErkJggg=="
  },
  "error": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOAAAABRCAYAAADLu6oxAAABpElEQVR42u3cwW3CQBAF0I9FLymCKz2kAIqghhRBAemBK0WkmuTEAaSAkYk9ZN67IBHjjzJarRd7JwEAAAAAAAAAgP9g9dsfvvbv31NO/PbxuRp77JxZXTLV7zUyh1sf2ByOF6/POnbprC6Z6lc/8+YAPO222RyOOe22d8MeOXbprC6Z6lc/8+4MeD7JmNE+9tils7pkql/9TGtAa0D1q7oGBP6WAQgpcBti6vT6yPQ7Z1aXTPV7zUwzILgEBQMQ8Cian7HdhuiTuR77oXP49Umu35/yJefM6pKpfrUzXYKCNSAYgAAAAAAAAAAAAADEfsDEfjL7AdVPa/poTa9+0Zo+WptrTa9+WtNrTa9+WtNbQ1gDqp8NuRA74iFuQ2htHq3p1U9renAJChiA4FE0P2PHbQj/S63ptTbXmj5a0wPWgGAAAgAAAAAAAAAAABD7AeXJ65w3VGr9LU9et7yhUutvefK65Q2VWn/Lk9ctzxpQnryqa0AgdsRDtKbPU1t/y5MnzwwILkHBAAQ8iiZPXqe8dbXW3/LkdcpzCQrWgGAAAkAfP0NP6Bflg/QOAAAAAElFTkSuQmCC",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOAAAABRCAYAAADLu6oxAAAAnElEQVR42u3csQ0AIRADwRX99wwJTRzMSB9b4uXEwRUwzr7fa1m/ZL7+/8ZYngAUEBQQADDCGGGMMAAAAAAAAAAAAAAAAAAAAAAAAOQqWq6iycphXkABQQEBICOMQcSbGmEAAAAAAAAAAAAAAAAAAAAAAADog6to8uTlMC+ggKCAAJARRp68jDAAAAAAAAAAAAAAAAAAAAAAAIx3AG4fR8ti5CwUAAAAAElFTkSuQmCC"
  },
  "happy": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASAAAACACAYAAACr6LTaAAAFF0lEQVR42u3dzY3iQBCG4cLaXDaIuZIDARAEMWwQE8DmsFeCIBr2BLIQeJCNXeX2854AtexSq36+Nl3uCAAAAAAAAAAAZmJnCtrhcjpc+99///m7q3Q94JFfpkDAmx9k0ZkCABSQigr+IwFhvdwC4DEwPnVdQAIS8KMrtPmBBLQhiQ/zg4YSkIo6jq/vfxERcT7uPzKOYqXIFklA1R/aVa2olQL+6/vf/fr9z2PHtTQ/2f5TLb4y7LEEazDg+5W+f92hezwbN0dlr5gQETV3Qs9dIcY6+KNdUytqlYe+nw549tT2n2rxlWFP14riOB/3dweZMg7bVKz8p3AvGMXBHva0r8gy7OlUDIAiy7Jnp4Kxhz3sybJHMyqA0A0PIGxERLTU9tCXwc9+Gxp7OR2udvlCAhLw5kdCtAQDAAoohpsMf6qourLBfyQgFGxzCR3eqJ6AVIx1Bvyre2TeW0KsH19z2kMBNRrw5geWYAs78LsOzcHBf8K/YAAAAAAAAAAAAAAAxPbeCY1Y5cmj1c5xA8JOaAFvfhA2IgKggFRUFZVi5T8SEOLDXctVOtkBCWiDAZ/9GhQJERJQosSH+UFDCUhFjdGnW0aMP1qXYqXIUhJQ9Yd2VStqpYC/HZn7+HnsuJbmJ9t/qsVXhj2WYA0GfL/S9687dI9n4+ao7BUTIqLmTuil3jU7NbNOrahVHvo6azzn4XyW/1SLrwx7ulYUx/m4vzvIlHHYpmLlP4V7wSgO9rCnfUWWYU+nYgAUWZY9OxWMPexhT5Y9mlEBhG54AGEjIqKltoe+DH73aN3bb5fT4WqXLyQgAW9+JERLMACggGK4yfCniqorG/xHAkLBNpfQ4Y3qCUjFWGfAv7pH5r0lxPrxNac9FFCjAW9+YAm2sAO/69AcHPwn/AsGAAAAAAAAAAAAAEBs753QiFWePFrtHDcg7IQW8OYHYSMiAApIRVVRKVb+IwEhPty1XKWTHZCANhjw2a9BkRAhASVKfJgfNJSAVNQYfbplxPijdSlWiiwlAVV/aFe1olYK+NuRuY+fx45raX6y/adafGXYYwnWYMD3K33/ukP3eDZujspeMSEiau6EXupds1Mz69SKWuWhr7PGcx7OZ/lPtfjKsKdrRXGcj/u7g0wZh20qVv5TuBeM4mAPe9pXZBn2dCoGQJFl2bNTwdjDHvZk2aMZFUDohgcQNiIiWmp76Mvgd4/Wvf12OR2udvlCAhLw5kdCtAQDAAoohpsMf6qourLBfyQgFGxzCR3eqJ6AVIx1Bvyre2TeW0KsH19z2kMBNRrw5geWYAs78LsOzcHBf8K/YAAAAAAAAAAAAAAAxPbeCY1Y5cmj1c5xA8JOaAFvfhA2IgKggFRUFZVi5T8SEOLDXctVOtkBCWiDAZ/9GhQJERJQosSH+UFDCUhFjdGnW0aMP1qXYqXIUhJQ9Yd2VStqpYC/HZn7+HnsuJbmJ9t/qsVXhj2WYA0GfL/S9687dI9n4+ao7BUTIqLmTuil3jU7NbNOrahVHvo6azzn4XyW/1SLrwx7ulYUx/m4vzvIlHHYpmLlP4V7wSgO9rCnfUWWYU+nYgAUWZY9OxWMPexhT5Y9mlEBhG54AGEjIqKltoe+DH73aN3bb5fT4WqXLyQgAW9+JERLMACggGK4yfCniqorG/xHAkLBNpfQ4Y3qCUjFWGfAv7pH5r0lxPrxNac9FFCjAW9+YAm2sAO/69AcHPwn/AsGAACQwn+GRMmyDynv0wAAAABJRU5ErkJggg==",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASAAAACACAYAAACr6LTaAAACEElEQVR42u3d0Q3DMAgFQNz9d3YX6E+JLPGcuwkimxhwpFAFAH/aloB0H0sQ+cJvhxC86/DZQw8hrAUvCGhBLjncFD9bC5bV3izv+khr2P78ip9pLbMWXnuDClqMWwzsJQjoa7K8apZ6cgfkc7ODuPssCfcxuI+RwZr74kAUPzIt9gXxI56BxAp6YkUPqIAAAAAAAAAAAAAAAAAAAAAAAAAAAACg/OMX6vxgQnIGAzqEwMBGFZC1gPNzz5EcbomfrQXLam+Wd32khHn001pmLbz2BhW0GLcY2EsQ0NdkedUs9eQOyOdmB3H3WRLuY3AfI4M198WBKH5kWuwL4kc8A4kV9MSKHlABAQAAAAAAAAAAAAAAAAAAAAAAAAAAQPnHL9T5wYTkDAZ0CIGBjSogawHn554jOdwSP1sLltXeLO/6SAnz6Ke1zFp47Q0qaDFuMbCXIKCvyfKqWerJHZDPzQ7i7rMk3MfgPkYGa+6LA1H8yLTYF8SPeAYSK+iJFT2gAgIAAAAAAAAAAAAAAAAAAAAAAAAAAIDyj1+o84MJyRkM6BACAxtVQNYCzs89R3K4JX62FiyrvVne9ZES5tFPa5m18NobVNBi3GJgL0FAX5PlVbPUkzsgn5sdxN1nSbiPwX2MDNbcFwei+JFpsS+IH/EMJFbQEyt6QAUEAAAAAAAAAAAAAAAAAAAAAAAAAHDaF8AWBzQPmH7TAAAAAElFTkSuQmCC"
  },
  "notification": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAAA8CAYAAAAXIjSNAAABLUlEQVR42u3dzQ0BQQAF4EemF0W46kEBilCDIhSgB1dFqIarbDLsL7vxfTeCl4iZnR2bfQkAAAAAAAAAADADqyk+9H7cP14fb04XOTPKYTxrXwH0V9rMhFOR85uctkc2OZ9zyrs3bM/XJMntsMsYr5Mzj5yuS0U59Zwy5Uz5rTW8HJwDQRa6Czf22r02g8qZR04tV073nGIO+V+WvsNzDCADR86AHOdAMPaVCPb/5chxBILYxgYDCPI/18LV9tOba8Dm833XmHLkLDXHEQgs4cAAAgAAAAAAAAAAACDaGeS4Q2lcjQ3RzhBtBtHOIEc7gxztDNoZ5OAcCKKdQWuCdgY52hniJvNytDPgBx3tDKCdwf8McqKdAYhtbDCAINoZ5MiJdgbAAAIDCIAlewIHczYZMUzbTQAAAABJRU5ErkJggg==",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAAA8CAYAAAAXIjSNAAAAj0lEQVR42u3dQQrAIAwEwG3o/7+sF/EBXirpDPQcbBbMySQAbGN9XepcreRN4PTnvE4JHLiB4BOvX9DO06yOmdQIpz8InMDpjwMBAAAAAAAAAAAAAAAAAAAAAAAA8exYvI0tcNjOIHDgBoLYzkBsZzCTGuH0B4ETOP0ROAAAAAAAAAAAAAAAAAAAAAAAfmgCaYRH0VdwkIUAAAAASUVORK5CYII="
  },
  "compacting": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAA2CAYAAAAoJkdiAAACFUlEQVR42u3cy03DQBAA0AlKLymCKz1QAEVQQ4qggPTAlSJSDZwiISt2/FvvOvPeDcnKJOvdYfzZiQDSOjw64Pr5/rskwOl8ORhmmKf0+js+84+XhDD/ho1OAK9f3xER8fPxtspxWU6+JGT811Bq/R2zD0CGyT91EdSOb/5VrAD6Tv7YH9Q9rvt5Q5Og1MSb8h1QddScf1uvv91UAHMHYK2Tv/Q/wNCJKDXxxk7E2vFrj38L86/5ewDZ1Z4AtUvQ2vGfdQFKAOxiAViASRJAtzTa8j2AtWO75mfJPKkx/7ZefyqAwid/zIkoHfvRd6gdv/b4Z/ZiCEACAIi7j27+l2Pdv6ceJ7744rcTXwUALgEACQAAAAgdgap2BMoeH8JegLA9VRIic0eg7PF15JH8S4y/CiB0pNERKdJ2RGqqI1D2+Doi4R4AOiLpiLTZ+EsA6IgUeTsiSQBIQHoCttERKHt8HZFwD4DQEUlHpK3G32YgCLsBAZcAj0uIW2nSV7KUerSSMf7pfDn0fe7Y+HOv//s+Z4v49x6PZYq/5firAMAlACABAAAAkbwjUOx8a6iORN4CJOY9BvQqKoSbgNFIQ4zbTqs1jhMfJiQAExCe/B7AUMm/5n7oGl1xlnYEyhIf9wAi035ocAkASACA9wCaegzoPQDvAaACACQAQAIAovhjwJodaXQEais+KgBAAgAkAABgv/4AEMA55/cq3TkAAAAASUVORK5CYII=",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAA2CAYAAAAoJkdiAAAAZUlEQVR42u3bMQEAAAjDsPk3DToGiQGuHjtIAAAAAAAAAAAAqDTP74MwhQkAAOaGuQFiBAAAAAAAAAAAAAAAAIjnK89XIEwAAMDcADGKEQAAAAAAAAAAAAAAAAAAAAAAAAAAuGkBAUsP8TiWPCIAAAAASUVORK5CYII="
  },
  "sleeping": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQgAAACUCAYAAABvJbdzAAACvUlEQVR42u3dMY7aQBSA4UfEHaCk4xAu3CDlCGktcYicgUNYSssRLLlJwSHSpUxOsamwVkhW5PFjoPi+ikWj3b8aMR5WLwIAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/mezZPGv798+Sv7I779/IiLi64+fm7XBGjRoqNfwxR4JzLFBAHkbRNOP0fRj2roSGjRoqNOwXRpxO59S15XQoEFDnQZHDMAGAUTuNWfp1UnMXKVERBx2++n18XLdPOv6RoMGDesbfIIAHDEAGwTgq9YaNGio0bAt+aX3Bxj3qMeHKo/vD12b8kBFgwYNdRscMQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAiAqDc9YOC80YEqJBg4a6DeZiAGFwDmCDAF64QTT9GE0/pq0roUGDhjoNi4f33s6n1HUlNGjQUKfBEQOwQQCR9z2ItXerMXPXGhFx2O2n18fLVYMGDW/a4BME4IgB2CAA/4uhQYOGd2qYQj7HPP489/7QtR9D16Y8WNGgQUO9BkcMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA4pWTtSLKJ/ikTe7RoEFD1QaDc4AwWQt4/gbR9GM0/Zi2roQGDRrqNGyXRtzOp9R1JTRo0FCnwREDsEEAkXvNWXp1EjNXKRERh91+en28XDfPur7RoEHD+gafIABHDMAGAfiqtQYNGmo0bEt+6f0Bxj3q8aHK4/tD16Y8UNGgQUPdBkcMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACiwuCctcNCM4aEaNCgoW6DuRhAGJwD2CCAF24QTT9G049p60po0KChTsPi4b238yl1XQkNGjTUaXDEAGwQQOR9D2Lt3WrM3LVGRBx2++n18XLVoEHDmzb4BAE4YgA2CMD/YmjQoOGdGqaQzzGPP8+9P3Ttx9C1KQ9WNGjQUK/BEQMAWO4fPnjJ7IrkykkAAAAASUVORK5CYII=",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQgAAACUCAYAAABvJbdzAAAC6ElEQVR42u3dQW4DIQwFUBPl/lemmy6qdtE0DeEzfk/KmoaMjaEjXAUAHGl+fra4mX/IDdDd7n5/fgmO70aj8ROMtoNzVHDM5uPDj7JyhpSYxieqglBaWjmNz0MT3/kBEZwWCpSWsd89aZuDCsLqaeUCZxAAAIAXpYA/bc3/Hd8SBIQGZ8IBvwTBVQJkerHu9eNLEAJTgFz3xTZbDAEa9Uqyd2cuFlvjRZOSkDU7B0dKcrDFKPdBkLly7U6UuwNSQjCpthgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAClLwZQS3uwLI9hCQKCA3R3NzcJgpOCo12AVm4vVkKD9OsnKVl0+hvajC0LndmHUyfxvnMfewahvbsHVHJotsiOAx+S2Tw57Ho4nUE0rHCH4Dy2isH2c3mc2GJwld/H+dCC8QWZwBQgKlwJwsolOahw358gZsh+q5yuR3x/W4yLuZuCy6xcuxPl7oCUEEyqLQYAAAAAAAAAAAAAAAAAAAAAAABQZ/Zj3eJm/iE3QMultRx032ZVv3Z/1fneWBesCk49L+DJsnKGlJjGJ6qCUFpaOY3PQxOv16Ju5haKptvOIUAEJyrbZxKERqyCM21ObD3fPLYzCG3+dBI3tn9zClDJQWW7NkFo7+4BlRyaLbLDyf7RD+hwBqEKXvl8DMF5bBWD7efyOLHF4Cq/j/OhBeMLMoEpQFS4EoSVS3JQ4b4/QcyQ/VY5XY/4/rYY5T4IMleu3Ylyd0BKCCbVFgMAAAAAAAAAAAAAAAAAAAAAAACo824sm7sGv5l/yA3QcmktB923WaXLe3W6N9YFq4JTzwt4sqycISWm8YmqIJSWVk7j89DE67Wom7mFoum2cwgQwYnK9pkEoRGr4EybE1vPN4/tDEKbP53Eje3fnAJUclDZrk0Q2rt7QCWHZovscLJ/9AM6nEGogtMPqrqNn/LyFERVELYYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAF19AK9BOSskUZiUAAAAAElFTkSuQmCC"
  },
  "waking": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAABECAYAAADwU7shAAAB7UlEQVR42u3dPU7DMBQA4BeUO8DIxiE6dEHiCF0rcYiegUNUYuUIlbowcIhujHCKMoGqQn8SYidxv28DhbjG7/U5ieVEAAAAAABpVf4FfNssZtvdn++eXqohnW+IamEjsHMHdkn9uRKeoAKpDPQyPhKIXwG2HyhdnVcF4qICu+v2SkxUCVTA1CS1yXIdERFvj/edHNd3fySQKU+WwM6t6/7kGB8JNOLKQP/jI4FGOOXJXVnP/Xz7xw315kGX4yOBRjxlHHtgl9CfWum+7NuwSKDep1alT3lU7sPjU3f5jf3++REREQ/Pr1XKytC0HQhr4cAUrtdrnral2xo1GlegyXL9cy1w6nrhnOP6bgeyVqC239ZN5WqHdlV8t9r+9btjx24Ws23p1dpzIIGtPxIojt5u9ByIpAnU9Rqh1Xy6vb2+Sb6o71A7Q3vucOqb1Bq68Y6PKRxJqu6lVG0JJLD//bcpzjmWRK2V7vFPrVIEtv5E+33hSlvKcygxzk0gNxFoVYGaBtxqPt3mqAxt24GwFg4AAAAAAAAAAAAAAAAAAGAsqj7f6KYdO6BGyXsilPaGBm+cwKYiIIGgoGug1Dtw5trps9R2UIFAAgESCDwHCs+BUIFAAoEEAqLf9wO1vQbQjpcMq0AggQAJBMDwfQHkMPjH+qKsNgAAAABJRU5ErkJggg==",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAABECAYAAADwU7shAAAAl0lEQVR42u3dQQ6AIAwEwIX4/y/DhReAIQoziWdj6dLIQRMAtmvjulrVBxrb8wgQCJDJwN/W51E3JhUlECCNvbZj77hfEaDvj+6TdtTTGruZeN5NiEMEBNX6oHAAmEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPExdogfbIEAgQABQBwiAAAAAAAAAAAAAAAAAAAAAADA2zp4XhwHHm+J7QAAAABJRU5ErkJggg=="
  },
  "poke-left": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOgAAAAkCAYAAACDg3a3AAABIElEQVR42u3cwRGCMBAF0ODYC0VYiKVYA0VQAD3QiNXoyYuj4ACyIXnvqOgfR5fdiCYlIFvNpxvvt+tjzZO23dAsfWxUdkRuDZny1uWdo88Qa1/gkXJryCw9b2+nqTsv/Zgu/Tj7JL8eR732/iyVknfyhsbn1pLJwjXov8eEqTk7Kjsit4ZMedvmhXfQthuaNV8qHSm3hszS87JagypUmfIUKJAmLrNsPWdHnsmisqO6f+mZueXtXSs6KBhxAQUKJa5B5+bj15z9bf5+P27LtcDe2RG5NWTKW5ang4IRF1CgAACQz44KR/71EliDggJN/kgMOiiQ9Y4Kkbs4gA4KKFBQoIDroNacoIOCAgUUKCQ7KhS+uwDooIACBQUKALV7AtfyUpeFD+oCAAAAAElFTkSuQmCC",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOgAAAAkCAYAAACDg3a3AAAAN0lEQVR42u3BMQEAAADCoPVPbQ0PoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeDeCpAABsvktkAAAAABJRU5ErkJggg=="
  },
  "poke-right": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOgAAAAkCAYAAACDg3a3AAABF0lEQVR42u3c0Q2CMBQF0ELcxSEYxFGcwSEYwB1YxGn0ix+iES3Qpu+c7yY3AR/to9iUgGp13wY8rpdnTsD5du/Wjj0yq0RepEy52+SeWnraLC/Qvxe61rxImRFz3+nXDhzGKQ3jtNk44ij122kht3dDy9zIKJls3IPmrqN/WWcfmVUiL1Km3H1ym+pBS/UMJXqUKJkRc1OrL4kUpgJppTCr7kEB+6D2Qe1HVp9rBoWKKVBQoEDa8y3uvD6e19mf9hiX43LW4kdklciLlCk3L9cMCpa4gAIFAIC6viRKhb8EAT0o0MaJCv5gjAIFnKhQ4wkAYAYFFCgoUMA+qH1QMIOCAgUUKCQnKgQ5AQDMoIACBQUKANG8APesV6xGD458AAAAAElFTkSuQmCC",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOgAAAAkCAYAAACDg3a3AAAAN0lEQVR42u3BMQEAAADCoPVPbQ0PoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeDeCpAABsvktkAAAAABJRU5ErkJggg=="
  },
  "tickle": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOAAAAAoCAYAAADnlvY4AAAB5ElEQVR42u3cMU7DMBTG8QfKHWBkY+EGDF2QWNhZK3EIzsAhkFgYOEIlFgYOwdaxPUWZUkVVG1Incevy+09t6uTV/mr7xY2/CAAH42ysC8+mk9XVxeX6/fXLxzrWz/Pjqlm2+VkpdKlDs8x8uYj7t69i6km/PPqdG4OAw1F1HSG6Ml8ueo9G+8ZKGZlm08kqIqI5yueYVfrE3GemoV8Z+lV9G/HY06Vd6USJtKVN9CtTv6rthNvXz4iI+H66i9Ry2xqzPtb8QkPESqVP7LZZaVs9c9aXfsevX9V2Yn1S8/Vf5d4fbpIaMFesoWL3+QHliEm/MvQbPIVJyeuHuF9JTWFy3I+Ndd8yRgpKv7z6VV2m21JITSdOoZ70K7Oe1SlUdJ/Ruq5fPZqdyg+UfmXq539A4IDogIAOCOiAAHRAIDwLGjtW1TZXcjaP91mdyhkrNeYQq4s5Y9LvuPUzAwJSUEAKmvSozhibMbtes88Gya7njrnZdMw2pl/Z+gEAEDxhgqdI8IShH08YIHjCBE8RnjD04wnDU4QnDE8YniI8YejHE4YnDP14wvAU4QlDP54wPGHoxxMmeIrwhKEfTxgg7IYAoAMCOiAAHRAInjDBU4QnDE8YAFJQQArKU4QnDP14wgD/gV/E9MWypONENQAAAABJRU5ErkJggg==",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOAAAAAoCAYAAADnlvY4AAAAOUlEQVR42u3BMQEAAADCoPVP7W8GoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAN4woAAH5TerlAAAAAElFTkSuQmCC"
  },
  "drag": {
    "body": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOAAAAAYCAYAAADj7PGVAAAA5klEQVR42u3cwQ2CQBAF0MHQi0VQiKVYg0VQgD3QiNXoycQQDRJwYcf3TkaRyU8YGVw0AthM83xwO5/ury8cL9dmyY6n9le6XvaMstWZ7eAzCLajAUEDwn9qx3PpeF5d6tP8XLpe9oyy1Zmt/fbC8ddK18ueUbY66k2OoF0/RNcPsdZ2e6uXPaNs+87mGhDClzAQf70Qv/bcO3fxsnS97BllqyObMyAYQUEDAhoQNCCgAUEDAlH43rfx2se75+Zuu5d62TPKVk82Z0AwgoIGBGKjH+TGin9CM/f9petlzyhb3ccmUMgDzZOR3gTiXTEAAAAASUVORK5CYII=",
    "ink": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOAAAAAYCAYAAADj7PGVAAAALElEQVR42u3BMQEAAADCoPVPbQsvoAAAAAAAAAAAAAAAAAAAAAAAAAAAgLcBVBgAAQs6ASwAAAAASUVORK5CYII="
  }
};

return { CRAB_FRAME_MS, CRAB_GUTTER, CRAB_SHEETS, CRAB_SHEET_URLS };
});

  (function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.__agCsMascotCore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  const MIN_SHOW_MS = 1000;
  const SLEEP_AFTER_MS = 60000;
  const EXTRA_MIN_MS = 20000;
  const EXTRA_SPAN_MS = 20000;
  const REACTION_PRIORITY = 13;
  const CRAB_EXTRAS = ['idle-look', 'idle-wave', 'idle-laptop', 'music'];

  const MOMENTS = {
    error: { state: 'error', animation: 'error', priority: 12, holdMs: 4800 },
    compacting: { state: 'compacting', animation: 'compacting', priority: 10, holdMs: 3600 },
    attention: { state: 'attention', animation: 'happy', priority: 4, holdMs: 5200 },
  };

  function freshStage(now) {
    return {
      sessionId: null,
      level: { state: 'idle', animation: 'idle', priority: 1 },
      moment: null,
      queued: null,
      reaction: null,
      extra: null,
      waking: false,
      asleep: false,
      quietSince: now,
      nextExtraAt: 0,
      current: null,
      animation: null,
      timer: null,
      clicks: [],
      press: null,
    };
  }

  function startMoment(stage, name, now) {
    const next = MOMENTS[name];
    stage.moment = { state: next.state, animation: next.animation, priority: next.priority, until: now + next.holdMs };
  }

  function takeMoment(stage, name, now) {
    if (!MOMENTS[name]) return false;
    if (stage.moment !== null && now < stage.moment.until && stage.moment.priority > MOMENTS[name].priority) {
      stage.queued = name;
      return false;
    }
    startMoment(stage, name, now);
    return true;
  }

  function levelFromActiveInfo(info) {
    if (!info) return { state: 'idle', animation: 'idle', priority: 1 };
    if (info.hasError) return { state: 'error', animation: 'error', priority: 12 };
    if (info.needsAttention) return { state: 'notification', animation: 'notification', priority: 11 };
    if (info.isCompacting) return { state: 'compacting', animation: 'compacting', priority: 10 };
    if (info.isConducting) return { state: 'conducting', animation: 'conducting', priority: 9 };
    if (info.isBuilding || info.hasBackgroundTasks) return { state: 'building', animation: 'building', priority: 8 };
    if (info.isThinking) return { state: 'thinking', animation: 'thinking', priority: 7 };
    if (info.isTyping || info.isRunning) return { state: 'typing', animation: 'typing', priority: 6 };
    if (info.isVoiceActive) return { state: 'music', animation: 'music', priority: 5 };
    return { state: 'idle', animation: 'idle', priority: 1 };
  }

  function decideStage(stage, now, level, around) {
    if (stage.moment !== null && now >= stage.moment.until) {
      stage.moment = null;
      if (stage.queued !== null) startMoment(stage, stage.queued, now);
      stage.queued = null;
    }
    if (stage.reaction !== null) {
      return { key: stage.reaction.key, mode: stage.reaction.mode, priority: REACTION_PRIORITY };
    }
    const held = stage.moment;
    const pick = held !== null && held.priority >= level.priority ? held : level;
    if (pick.state !== 'idle') {
      stage.asleep = false;
      stage.waking = false;
      stage.extra = null;
      stage.nextExtraAt = 0;
      stage.quietSince = now;
      return { key: pick.animation, mode: 'loop', priority: pick.priority };
    }
    if (!stage.asleep && now - stage.quietSince >= SLEEP_AFTER_MS) {
      stage.asleep = true;
      stage.extra = null;
    }
    if (stage.asleep) return { key: 'sleeping', mode: 'loop', priority: 1 };
    if (stage.waking) return { key: 'waking', mode: 'once', priority: 1 };
    if (stage.extra === null && around.extrasAllowed && around.extras.length > 0) {
      if (stage.nextExtraAt === 0) {
        stage.nextExtraAt = now + EXTRA_MIN_MS + around.random() * EXTRA_SPAN_MS;
      } else if (now >= stage.nextExtraAt) {
        stage.extra = around.extras[Math.floor(around.random() * around.extras.length)];
      }
    }
    if (stage.extra !== null) return { key: stage.extra, mode: 'once', priority: 1 };
    return { key: 'idle', mode: 'loop', priority: 1 };
  }

  function finishStage(stage, key, now, random) {
    if (stage.reaction !== null && stage.reaction.key === key && !stage.reaction.fresh) stage.reaction = null;
    if (stage.extra === key) {
      stage.extra = null;
      stage.nextExtraAt = now + EXTRA_MIN_MS + random() * EXTRA_SPAN_MS;
    }
    if (key === 'waking') stage.waking = false;
  }

  function switchSettles(stage, next, now) {
    const current = stage.current;
    return (
      current === null ||
      current.mode !== 'loop' ||
      current.priority === REACTION_PRIORITY ||
      next.priority > current.priority ||
      now - current.start >= MIN_SHOW_MS
    );
  }

  function nextDecisionAt(stage, now, waitSettle, playMs) {
    let at = Infinity;
    if (stage.moment !== null) at = Math.min(at, stage.moment.until);
    if (waitSettle && stage.current !== null) at = Math.min(at, stage.current.start + MIN_SHOW_MS);
    if (stage.current !== null && stage.current.mode === 'once' && stage.current.done !== true) {
      at = Math.min(at, stage.current.start + playMs(stage.current.key));
    }
    if (!stage.asleep && stage.level !== null && stage.level.state === 'idle') {
      at = Math.min(at, stage.quietSince + SLEEP_AFTER_MS);
    }
    if (stage.extra === null && stage.nextExtraAt > now) at = Math.min(at, stage.nextExtraAt);
    return at;
  }

  function cellSize(sheet, gutter) {
    return [sheet.box[2] + gutter * 2, sheet.box[3] + gutter * 2];
  }

  function frameOffset(sheet, frame, gutter) {
    const [cw, ch] = cellSize(sheet, gutter);
    const cols = sheet.columns || 8;
    return `translate(${-((frame % cols) * cw + gutter) * 2}px, ${-(Math.floor(frame / cols) * ch + gutter) * 2}px)`;
  }

  return {
    MIN_SHOW_MS,
    SLEEP_AFTER_MS,
    EXTRA_MIN_MS,
    EXTRA_SPAN_MS,
    REACTION_PRIORITY,
    CRAB_EXTRAS,
    MOMENTS,
    freshStage,
    takeMoment,
    levelFromActiveInfo,
    decideStage,
    finishStage,
    switchSettles,
    nextDecisionAt,
    cellSize,
    frameOffset,
  };
});

  const mascotCore = globalThis.__agCsMascotCore;
  const crabAssets = globalThis.__agCsCrabAssets;
  if (!mascotCore || !crabAssets) return;

  let destroyed = false;
  const motionMode = ctx?.modules?.clawdMascotMotion;
  const motionReduced = () => motionMode !== 'always' && motionMode !== 'gentle' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const crabState = {
    root: null,
    sprite: null,
    strip: null,
    stage: mascotCore.freshStage(Date.now()),
    wasRunning: false,
    run: null,
    convKey: null,
    convView: null,
    baselineReady: false,
    lastErrorSig: '',
    lastCompactCount: 0,
    lastTurnErrorAt: 0,
    anchor: null,
    fastSyncTimer: null,
  };

  function playCrabAnimation(strip, key, mode) {
    if (crabState.stage.animation) {
      crabState.stage.animation.cancel();
      crabState.stage.animation = null;
    }
    const sheet = crabAssets.CRAB_SHEETS[key];
    if (!sheet) return;
    if (motionReduced() && !crabState.stage.reaction) {
      strip.style.transform = mascotCore.frameOffset(sheet, sheet.still, crabAssets.CRAB_GUTTER);
      return;
    }
    strip.style.transform = '';
    const keyframes = [];
    const duration = sheet.frames * crabAssets.CRAB_FRAME_MS;
    const playOnce = mode === 'once';
    // Let the stage keep its current state, but stop ambient motion after one pass.
    const loop = !playOnce && (motionMode !== 'gentle' || crabState.stage.reaction !== null);
    for (let f = 0; f < sheet.frames; f++) {
      keyframes.push({
        offset: f / sheet.frames,
        transform: mascotCore.frameOffset(sheet, f, crabAssets.CRAB_GUTTER),
        easing: 'steps(1)',
      });
    }
    const lastFrame = loop ? 0 : playOnce ? sheet.frames - 1 : sheet.still;
    keyframes.push({
      offset: 1,
      transform: mascotCore.frameOffset(sheet, lastFrame, crabAssets.CRAB_GUTTER),
    });
    const anim = strip.animate(keyframes, {
      duration,
      iterations: loop ? Infinity : 1,
      fill: 'forwards',
    });
    crabState.stage.animation = anim;
    if (playOnce) {
      anim.finished.then(
        () => {
          if (crabState.stage.animation !== anim || !crabState.stage.current || crabState.stage.current.key !== key || crabState.stage.current.done) return;
          crabState.stage.current.done = true;
          mascotCore.finishStage(crabState.stage, key, Date.now(), Math.random);
          stepCrab();
        },
        () => {}
      );
    }
  }

  const decodedCrabUrls = new Set();
  function predecodeCrabUrl(url) {
    if (!url || decodedCrabUrls.has(url) || typeof Image !== 'function') return;
    decodedCrabUrls.add(url);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      if (typeof img.decode === 'function') img.decode().catch(() => {});
    } catch {}
  }

  function showCrabSheet(next, now) {
    const sheet = crabAssets.CRAB_SHEETS[next.key];
    const urls = crabAssets.CRAB_SHEET_URLS[next.key];
    if (!sheet || !urls || !crabState.root || !crabState.strip) return;
    predecodeCrabUrl(urls.body);
    predecodeCrabUrl(urls.ink);
    const [cw, ch] = mascotCore.cellSize(sheet, crabAssets.CRAB_GUTTER);
    crabState.stage.current = { key: next.key, mode: next.mode, priority: next.priority, start: now };
    if (crabState.stage.reaction && crabState.stage.reaction.key === next.key) {
      crabState.stage.reaction.fresh = false;
    }
    const st = crabState.root.style;
    st.setProperty('--ag-cs-mascot-sheet', 'url("' + urls.body + '")');
    st.setProperty('--ag-cs-crab-ink', 'url("' + urls.ink + '")');
    st.setProperty('--ag-cs-mascot-x', String(sheet.box[0]));
    st.setProperty('--ag-cs-mascot-y', String(sheet.box[1]));
    st.setProperty('--ag-cs-mascot-w', String(sheet.box[2]));
    st.setProperty('--ag-cs-mascot-h', String(sheet.box[3]));
    st.setProperty('--ag-cs-mascot-cell-w', String(cw));
    st.setProperty('--ag-cs-mascot-columns', '8');
    st.setProperty('--ag-cs-mascot-strip-h', String(ch * Math.ceil(sheet.frames / 8)));
    crabState.root.setAttribute('data-animation', next.key);
    playCrabAnimation(crabState.strip, next.key, next.mode);
    if (!crabState.root.hasAttribute('data-ready')) crabState.root.setAttribute('data-ready', '');
    document.documentElement?.setAttribute?.('data-ag-cs-crab-ready', '1');
  }

  function stepCrab() {
    if (destroyed || document.hidden || !crabState.root || !crabState.strip) return;
    const now = Date.now();
    if (
      crabState.stage.current &&
      crabState.stage.current.mode === 'once' &&
      !crabState.stage.current.done &&
      now - crabState.stage.current.start >= (crabAssets.CRAB_SHEETS[crabState.stage.current.key]?.frames || 1) * crabAssets.CRAB_FRAME_MS
    ) {
      crabState.stage.current.done = true;
      mascotCore.finishStage(crabState.stage, crabState.stage.current.key, now, Math.random);
    }
    const next = mascotCore.decideStage(crabState.stage, now, crabState.stage.level, {
      extras: mascotCore.CRAB_EXTRAS,
      extrasAllowed: !motionReduced() && !document.hidden,
      random: Math.random,
    });
    const switching =
      !crabState.stage.current ||
      next.key !== crabState.stage.current.key ||
      (crabState.stage.reaction && crabState.stage.reaction.fresh);
    const settled = mascotCore.switchSettles(crabState.stage, next, now);
    if (switching && settled) {
      showCrabSheet(next, now);
    }
    if (crabState.stage.timer) clearTimeout(crabState.stage.timer);
    crabState.stage.timer = null;
    const at = mascotCore.nextDecisionAt(
      crabState.stage,
      now,
      switching && !settled,
      (k) => (crabAssets.CRAB_SHEETS[k]?.frames || 1) * crabAssets.CRAB_FRAME_MS
    );
    if (at !== Infinity) {
      crabState.stage.timer = setTimeout(() => {
        crabState.stage.timer = null;
        stepCrab();
      }, Math.max(0, at - now));
    }
  }

  function buildCrabNode() {
    const root = document.createElement('span');
    root.className = 'ag-cs-crab';
    root.setAttribute('aria-hidden', 'true');
    root.setAttribute('data-ag-no-i18n', '');
    const sprite = document.createElement('span');
    sprite.className = 'ag-cs-crab-sprite';
    const strip = document.createElement('span');
    strip.className = 'ag-cs-crab-strip';
    sprite.appendChild(strip);
    root.appendChild(sprite);

    const hit = document.createElement('span');
    hit.className = 'ag-cs-crab-hit';
    hit.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      let wokeOnDown = false;
      if (crabState.stage.asleep) {
        crabState.stage.asleep = false;
        crabState.stage.waking = true;
        wokeOnDown = true;
      }
      crabState.stage.quietSince = Date.now();
      crabState.stage.press = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, lifted: false, wokeOnDown };
      try { hit.setPointerCapture(ev.pointerId); } catch {}
    });
    hit.addEventListener('pointermove', (ev) => {
      const p = crabState.stage.press;
      if (!p || p.lifted || ev.pointerId !== p.id) return;
      if (Math.hypot(ev.clientX - p.x, ev.clientY - p.y) < 4) return;
      p.lifted = true;
      crabState.stage.clicks = [];
      crabState.stage.reaction = { key: 'drag', mode: 'loop', fresh: true };
      stepCrab();
    });
    const endPress = (ev, allowPoke) => {
      const p = crabState.stage.press;
      if (!p || ev.pointerId !== p.id) return;
      const lifted = p.lifted;
      const wokeOnDown = Boolean(p.wokeOnDown);
      crabState.stage.press = null;
      if (lifted) {
        crabState.stage.reaction = null;
        stepCrab();
        return;
      }
      if (wokeOnDown) {
        stepCrab();
        return;
      }
      if (!allowPoke) return;
      const now = Date.now();
      if (crabState.stage.clicks.length > 0 && now - crabState.stage.clicks[crabState.stage.clicks.length - 1] > 450) {
        crabState.stage.clicks = [];
      }
      crabState.stage.clicks.push(now);
      if (crabState.stage.clicks.length >= 4) {
        crabState.stage.clicks = [];
        crabState.stage.reaction = { key: 'tickle', mode: 'once', fresh: true };
        stepCrab();
        return;
      }
      const box = hit.getBoundingClientRect();
      const key = ev.clientX - box.left < box.width / 2 ? 'poke-left' : 'poke-right';
      crabState.stage.reaction = { key, mode: 'once', fresh: true };
      stepCrab();
    };
    hit.addEventListener('pointerup', (ev) => endPress(ev, true));
    hit.addEventListener('pointercancel', (ev) => endPress(ev, false));
    hit.addEventListener('click', (ev) => ev.stopPropagation());
    root.appendChild(hit);
    return { root, sprite, strip };
  }

  function unmountCrab() {
    if (crabState.stage.timer) clearTimeout(crabState.stage.timer);
    if (crabState.stage.animation) crabState.stage.animation.cancel();
    if (crabState.fastSyncTimer) {
      clearTimeout(crabState.fastSyncTimer);
      crabState.fastSyncTimer = null;
    }
    if (crabState.root && crabState.root.parentElement) crabState.root.parentElement.removeChild(crabState.root);
    if (crabState.anchor) crabState.anchor.removeAttribute('data-ag-cs-crab-anchor');
    document.documentElement?.removeAttribute?.('data-ag-cs-crab-ready');
    for (const el of document.querySelectorAll?.('[data-ag-cs-takeover="1"], [data-ag-cs-queued="1"], [data-ag-cs-slash-open="1"]') || []) {
      el.removeAttribute('data-ag-cs-takeover');
      el.removeAttribute('data-ag-cs-queued');
      el.removeAttribute('data-ag-cs-slash-open');
    }
    crabState.root = null;
    crabState.sprite = null;
    crabState.strip = null;
    crabState.anchor = null;
    crabState.wasRunning = false;
    crabState.run = null;
    crabState.convKey = null;
    crabState.convView = null;
    crabState.baselineReady = false;
    crabState.lastErrorSig = '';
    crabState.lastCompactCount = 0;
    crabState.lastTurnErrorAt = 0;
    crabState.stage = mascotCore.freshStage(Date.now());
  }

  const SIDE_CONVERSATION_SELECTOR = '[data-testid="subagent-tab-conversation"], [data-testid="side-question-tab-conversation"]';
  const COMPLETION_GRACE_MS = 2700;
  const NUMERIC_STEP_STATUSES = new Map([
    [1, 'pending'],
    [2, 'running'],
    [3, 'done'],
    [4, 'invalid'],
    [5, 'cleared'],
    [6, 'canceled'],
    [7, 'error'],
    [8, 'generating'],
    [9, 'waiting'],
    [11, 'queued'],
    [12, 'interrupted'],
  ]);
  const ACTIVE_STEP_STATUSES = new Set(['pending', 'running', 'generating', 'queued']);
  const CANCELED_STEP_STATUSES = new Set(['canceled', 'cancelled', 'interrupted']);
  const CONDUCTING_TOOLS = new Set(['invoke_subagent', 'swarm', 'run_workflow', 'manage_subagents', 'send_message', 'define_subagent']);
  const TYPING_TOOLS = new Set([
    'edit_file',
    'write_file',
    'create_file',
    'apply_patch',
    'apply_diff',
    'replace_file_content',
    'multi_replace_file_content',
    'delete_file',
    'code_action',
  ]);
  const THINKING_TOOLS = new Set([
    'read_file',
    'view_file',
    'view_file_outline',
    'read_document',
    'view_code_item',
    'list_directory',
    'list_dir',
    'grep',
    'grep_search',
    'search',
    'search_code',
    'code_search',
    'find_by_name',
    'find_files',
    'glob',
    'search_web',
    'web_search',
    'update_focus',
    'update_steps',
    'update_plan',
    'command_status',
    'check_command_status',
    'wait_for_command',
  ]);
  const ATTENTION_TOOLS = new Set(['ask_question', 'ask_user_question', 'request_approval', 'request_user_input']);

  function findPrimaryCard() {
    const cards = document.querySelectorAll('.surface-composer');
    for (const c of cards) {
      if (!c.closest(SIDE_CONVERSATION_SELECTOR)) return c;
    }
    return cards[0] || null;
  }

  function getMainConversationView() {
    const views = document.querySelectorAll('[data-testid="conversation-view"]');
    for (const v of views) {
      if (!v.closest(SIDE_CONVERSATION_SELECTOR)) return v;
    }
    return null;
  }

  function isInsideMarkdownOrUserText(el) {
    return Boolean(
      el &&
      el.closest &&
      el.closest('[data-markdown-root], .prose, .markdown, code, pre, [data-testid="user-message-content"], .agy-user-bubble')
    );
  }

  function isVisibleEl(el) {
    if (!el || el.hidden || el.isConnected === false) return false;
    if (typeof window.getComputedStyle === 'function') {
      try {
        const cs = window.getComputedStyle(el);
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')) return false;
      } catch {}
    }
    if (typeof el.getBoundingClientRect !== 'function') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && (typeof r.height !== 'number' || r.height > 0);
  }

  function findNativeProps(el, matches) {
    if (!el) return null;
    const key = Object.keys(el).find((name) => name.startsWith('__reactFiber$'));
    for (let fiber = key && el[key], depth = 0; fiber && depth < 30; fiber = fiber.return, depth++) {
      if (fiber.memoizedProps && matches(fiber.memoizedProps)) return fiber.memoizedProps;
    }
    return null;
  }

  function parseTimestamp(value) {
    if (typeof value === 'string') return Date.parse(value);
    if (typeof value?.getTime === 'function') return value.getTime();
    if (value?.seconds == null) return NaN;
    return Number(value.seconds) * 1000 + Math.floor(Number(value.nanos || 0) / 1e6);
  }

  function stepKind(step) {
    return step?.step?.case || step?.type;
  }

  function normalizeToolName(value) {
    if (typeof value !== 'string') return '';
    return value
      .split(/[.:/]/)
      .at(-1)
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .replace(/-/g, '_')
      .toLowerCase();
  }

  function stepStatus(step) {
    const raw = step?.status ?? step?.metadata?.status;
    if (typeof raw === 'number') return NUMERIC_STEP_STATUSES.get(raw) || '';
    return String(raw || '').replace(/^CORTEX_STEP_STATUS_/, '').toLowerCase();
  }

  function isUserInputStep(step) {
    const kind = stepKind(step);
    return kind === 'userInput' || kind === 14 || kind === 'CORTEX_STEP_TYPE_USER_INPUT';
  }

  function isPlannerResponseStep(step) {
    const kind = stepKind(step);
    return kind === 'plannerResponse' || kind === 15 || kind === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE';
  }

  function classifyActiveStepPhase(step) {
    if (!step) return 'thinking';
    const rawKind = stepKind(step);
    const kind = typeof rawKind === 'string'
      ? normalizeToolName(rawKind.replace(/^CORTEX_STEP_TYPE_/, ''))
      : '';
    const toolName = normalizeToolName(step?.metadata?.toolCall?.name) || kind;
    if (isPlannerResponseStep(step)) {
      const value = step?.step?.value || step?.plannerResponse;
      return (value?.response?.trim?.() || value?.modifiedResponse?.trim?.() || value?.media?.length)
        ? 'typing'
        : 'thinking';
    }
    if (CONDUCTING_TOOLS.has(toolName) || CONDUCTING_TOOLS.has(kind)) return 'conducting';
    if (TYPING_TOOLS.has(toolName) || TYPING_TOOLS.has(kind)) return 'typing';
    if (THINKING_TOOLS.has(toolName) || THINKING_TOOLS.has(kind)) return 'thinking';
    return 'building';
  }

  function inspectNativeTurn(convView) {
    const empty = {
      hasNativeProps: false,
      isRunning: false,
      phase: null,
      needsAttention: false,
      latestCompletedAt: NaN,
      hasError: false,
      hasCanceled: false,
    };
    if (!convView || typeof convView.querySelectorAll !== 'function') return empty;
    const latestInMain = (selector) => Array.from(convView.querySelectorAll(selector))
      .reverse()
      .find((el) => !el.closest(SIDE_CONVERSATION_SELECTOR));
    const replyEl = latestInMain('[data-testid="agent-response"]');
    const resolveTurnProps = (el) => {
      if (!el) return null;
      const legacy = findNativeProps(el, (p) => Array.isArray(p.container?.steps) && typeof p.isRunning === 'boolean');
      if (legacy) return legacy;
      const base =
        findNativeProps(el, (p) => Array.isArray(p.container?.steps) && Object.hasOwn(p, 'continuesIntoNextTurn')) ||
        findNativeProps(el, (p) => Array.isArray(p.container?.steps));
      if (!base) return null;
      let isRunning = false;
      if (base.container.isLatest !== false) {
        let resolved = null;
        const wf = typeof el.querySelector === 'function' ? el.querySelector('button[data-testid="worked-for-collapsible"]') : null;
        if (wf) {
          const wKey = Object.keys(wf).find((name) => name.startsWith('__reactFiber$'));
          let wfFiber = wKey && wf[wKey];
          for (let depth = 0; wfFiber && depth < 10; depth++, wfFiber = wfFiber.return) {
            if (typeof wfFiber.memoizedProps?.isRunning === 'boolean') {
              resolved = wfFiber.memoizedProps.isRunning;
              break;
            }
          }
        }
        if (resolved === null) {
          const rKey = Object.keys(el).find((name) => name.startsWith('__reactFiber$'));
          let rFiber = rKey && el[rKey];
          for (let depth = 0; rFiber && depth < 20; depth++, rFiber = rFiber.return) {
            const p = rFiber.memoizedProps;
            if (p && !Array.isArray(p.container?.steps) && p.status !== undefined) {
              if (p.status === 2 || p.status === 'CASCADE_RUN_STATUS_RUNNING' || p.status === 'RUNNING') {
                resolved = true;
              }
              break;
            }
          }
        }
        if (resolved === null) {
          resolved = base.container.steps.some((s) =>
            [1, 2, 8, 11].includes(s?.status) ||
            /^(?:CORTEX_STEP_STATUS_)?(?:PENDING|RUNNING|GENERATING|QUEUED)$/i.test(String(s?.status || ''))
          );
        }
        isRunning = Boolean(resolved);
      }
      return { ...base, isRunning };
    };
    const reply = resolveTurnProps(replyEl);
    if (!reply) return empty;

    const userEl = latestInMain('[data-testid="user-input-step"]');
    const userProps = findNativeProps(userEl, (p) => p.userStep || (p.step?.$typeName?.endsWith('UserInput') && p.metadata));
    const sentAt = parseTimestamp((userProps?.userStep?.metadata || userProps?.metadata)?.createdAt);
    const userValid = Number.isFinite(sentAt) && !userProps?.sendError && !(userProps?.userStep?.step?.value || userProps?.step)?.isQueuedMessage;

    const steps = reply.container.steps;
    let userIndex = -1;
    for (let i = steps.length - 1; i >= 0; i--) {
      if (isUserInputStep(steps[i])) {
        userIndex = i;
        break;
      }
    }
    const replySteps = userIndex >= 0 ? steps.slice(userIndex + 1) : steps;
    const nativeRunning = Boolean(reply.isRunning && reply.container.isLatest !== false);

    let needsAttention = false;
    for (const step of replySteps) {
      const st = stepStatus(step);
      const toolName = normalizeToolName(step?.metadata?.toolCall?.name) || normalizeToolName(String(stepKind(step) || '').replace(/^CORTEX_STEP_TYPE_/, ''));
      if (st === 'waiting' || (ACTIVE_STEP_STATUSES.has(st) && ATTENTION_TOOLS.has(toolName))) {
        needsAttention = true;
        break;
      }
    }

    let phase = null;
    if (nativeRunning) {
      for (let i = replySteps.length - 1; i >= 0; i--) {
        if (ACTIVE_STEP_STATUSES.has(stepStatus(replySteps[i]))) {
          phase = classifyActiveStepPhase(replySteps[i]);
          break;
        }
      }
      if (!phase) phase = 'thinking';
    }

    let hasError = false;
    let hasCanceled = false;
    let latestCompletedAt = NaN;
    if (!nativeRunning && reply.container.isLatest !== false && !reply.continuesIntoNextTurn) {
      for (const step of replySteps) {
        const st = stepStatus(step);
        if (step?.error || st === 'error' || st === 'failed') hasError = true;
        if (CANCELED_STEP_STATUSES.has(st)) hasCanceled = true;
      }
      if (!hasError && !hasCanceled && userValid && (userIndex < 0 || parseTimestamp(steps[userIndex]?.metadata?.createdAt) === sentAt)) {
        const final = replySteps[replySteps.length - 1];
        if (final && isPlannerResponseStep(final) && stepStatus(final) === 'done') {
          const answer = final.step?.value || final.plannerResponse;
          if (answer?.response || answer?.modifiedResponse || answer?.media?.length) {
            const completedAt = parseTimestamp(final.metadata?.completedAt ?? final.metadata?.finishedGeneratingAt);
            if (completedAt >= sentAt) latestCompletedAt = completedAt;
          }
        }
      }
    }

    return {
      hasNativeProps: true,
      isRunning: nativeRunning,
      phase,
      needsAttention,
      latestCompletedAt,
      hasError,
      hasCanceled,
    };
  }

  const STOP_TESTID_SELECTOR = '[data-testid="input-cancel-button"], [data-testid="stop-button"]';
  const STOP_EXPLICIT_LABEL_RE = /\b(stop generating|stop response|cancel generation|cancel response|abort)\b|停止生成|停止响应|终止生成|取消生成|^(?:stop|停止)$/i;
  const STOP_EXCLUDE_LABEL_RE = /voice|mic|record|语音|麦克风|录制|录音|attach|file|image|queue|edit|附件|排队|编辑/i;

  function findStopButton(inputBox) {
    if (!inputBox) return null;
    const direct = inputBox.querySelectorAll(STOP_TESTID_SELECTOR);
    for (const btn of direct) {
      if (isVisibleEl(btn)) return btn;
    }
    const buttons = inputBox.querySelectorAll('button[aria-label], button[title]');
    for (const btn of buttons) {
      const label = `${btn.getAttribute('aria-label') || ''} ${btn.getAttribute('title') || ''}`.trim();
      if (!label || STOP_EXCLUDE_LABEL_RE.test(label) || !STOP_EXPLICIT_LABEL_RE.test(label)) continue;
      if (isVisibleEl(btn)) return btn;
    }
    return null;
  }

  function isRunningPanelExpanded(panel) {
    if (!panel) return false;
    const text = String(panel.textContent || '').trim();
    if (!text) return false;
    const cls = String(panel.className || '');
    if (cls.includes('grid-rows-[1fr]')) return true;
    if (cls.includes('grid-rows-[0fr]')) return false;
    if (typeof panel.getBoundingClientRect === 'function') {
      return panel.getBoundingClientRect().height > 4;
    }
    return false;
  }

  const RUNNING_ITEMS_SELECTOR = '[data-testid="running-items-panel"], [data-testid="running-items-card"]';

  function inspectRunningTasks(anchorCard) {
    const inputBox = (anchorCard && anchorCard.closest('[data-testid="agent-input-box"]')) || document.querySelector('[data-testid="agent-input-box"]');
    const panels = [];
    const scoped = inputBox ? inputBox.querySelectorAll(RUNNING_ITEMS_SELECTOR) : [];
    for (const panel of scoped) {
      if (isRunningPanelExpanded(panel)) panels.push(panel);
    }
    if (panels.length === 0) {
      const globalPanels = document.querySelectorAll(RUNNING_ITEMS_SELECTOR);
      for (const panel of globalPanels) {
        if (panel.closest('[data-testid="subagent-tab-conversation"]')) continue;
        if (isRunningPanelExpanded(panel)) panels.push(panel);
      }
    }
    if (panels.length === 0) {
      return { hasBackgroundTasks: false, isConducting: false, hasBlockedTask: false };
    }
    const text = panels.map((p) => String(p.textContent || '').trim()).join(' ');
    const hasBlockedTask = /\bblocked\b|受阻|waiting on you|等待您处理|waiting for your approval|等待您的批准/i.test(text);
    const hasMultiTasks = Array.from(text.matchAll(/(\d+)\s*(?:subagents?|tasks?|items?|background|个|项)/gi)).some((m) => Number(m[1]) >= 2);
    const isConducting = /subagent|子\s*agent|\bswarm\b|协作|编排/i.test(text) || hasMultiTasks;
    return { hasBackgroundTasks: true, isConducting, hasBlockedTask };
  }

  function hasTakeoverNotification() {
    const cards = document.querySelectorAll('[data-testid="interaction-takeover-card"], [data-testid*="ask-question"], [data-testid*="user-question"], [data-testid*="approval"]');
    for (const card of cards) {
      if (card.closest(SIDE_CONVERSATION_SELECTOR)) continue;
      if (isVisibleEl(card)) return true;
    }
    return false;
  }

  const VOICE_SCREEN_EXCLUDE_RE = /screen\s+recording|browser\s+recording|屏幕录制|浏览器操作录像/i;
  const VOICE_ACTIVE_BTN_RE = /stop\s+(?:voice(?:\s+recording)?|recording)|end\s+voice(?:\s+mode)?|cancel\s+recording|停止(?:语音(?:录制)?|录制)|结束语音(?:模式)?|取消录制/i;
  const VOICE_PRESSED_BTN_RE = /voice|mic|record|dictat|audio|语音|麦克风|录制|录音|听写/i;
  const VOICE_MUTE_EXCLUDE_RE = /mute|speaker|静音|扬声器/i;
  const VOICE_STATUS_TEXT_RE = /^(?:Finalizing transcription|Sending transcribed message|Voice mode in progress|正在完成语音转写|正在发送转写消息|语音模式进行中)/i;

  function isVoiceModeActive(inputBox) {
    const transcripts = document.querySelectorAll('[data-testid="live-transcript"]');
    for (const el of transcripts) {
      if (el.closest(SIDE_CONVERSATION_SELECTOR)) continue;
      if (isVisibleEl(el)) return true;
    }
    if (inputBox) {
      const btns = inputBox.querySelectorAll('button');
      for (const btn of btns) {
        const shortText = String(btn.textContent || '').trim();
        const label = [
          btn.getAttribute('aria-label') || '',
          btn.getAttribute('title') || '',
          btn.getAttribute('data-ag-orig-aria-label') || '',
          btn.getAttribute('data-ag-orig-title') || '',
          shortText.length <= 40 ? shortText : '',
        ].join(' ').trim();
        if (!label || VOICE_SCREEN_EXCLUDE_RE.test(label)) continue;
        if (VOICE_ACTIVE_BTN_RE.test(label)) {
          if (isVisibleEl(btn)) return true;
          continue;
        }
        if (btn.getAttribute('aria-pressed') === 'true') {
          const idAndLabel = `${label} ${btn.getAttribute('data-testid') || ''}`;
          if (!VOICE_MUTE_EXCLUDE_RE.test(idAndLabel) && VOICE_PRESSED_BTN_RE.test(idAndLabel) && isVisibleEl(btn)) return true;
        }
      }
      const leaves = inputBox.querySelectorAll('span, div, p');
      for (const el of leaves) {
        if (el.children.length > 0) continue;
        const t = String(el.textContent || '').trim();
        if (t.length > 0 && t.length <= 80 && VOICE_STATUS_TEXT_RE.test(t) && isVisibleEl(el)) return true;
      }
    }
    return false;
  }

  const countedCompactNodes = new Set();

  function inspectConversationSignals(convView) {
    if (!convView) return { isCompacting: false, compactCount: 0, errorSig: '' };

    const children = convView.children || [];
    const tailStart = Math.max(0, children.length - 10);

    let isCompacting = false;
    const statusNodes = convView.querySelectorAll('[role="status"], [data-testid*="compact" i]');
    for (const el of statusNodes) {
      if (isInsideMarkdownOrUserText(el)) continue;
      const t = String(el.textContent || '').trim();
      if (t.length <= 80 && /^(Compacting|正在压缩)/i.test(t) && isVisibleEl(el)) {
        isCompacting = true;
        break;
      }
    }
    if (!isCompacting) {
      const startIdx = Math.max(0, children.length - 6);
      for (let i = startIdx; i < children.length && !isCompacting; i++) {
        const leaves = children[i].querySelectorAll('span, div, p');
        for (const el of leaves) {
          if (el.children.length > 0 || isInsideMarkdownOrUserText(el)) continue;
          const t = String(el.textContent || '').trim();
          if (t.length > 0 && t.length <= 80 && /^(Compacting|正在压缩)/i.test(t) && isVisibleEl(el)) {
            isCompacting = true;
            break;
          }
        }
      }
    }

    for (const el of countedCompactNodes) {
      if (!el.isConnected) countedCompactNodes.delete(el);
    }
    const compactRe = /^(The conversation was compacted|对话上下文已自动压缩|生成此回复期间对话已被压缩)/i;
    for (let i = tailStart; i < children.length; i++) {
      const compactCandidates = children[i].querySelectorAll('div, span, p');
      for (const el of compactCandidates) {
        if (el.children.length > 2 || isInsideMarkdownOrUserText(el)) continue;
        const t = String(el.textContent || '').trim();
        if (t.length === 0 || t.length > 140 || !compactRe.test(t)) continue;
        if (el.parentElement && el.parentElement.children.length <= 2 && compactRe.test(String(el.parentElement.textContent || '').trim())) continue;
        countedCompactNodes.add(el);
      }
    }
    const compactCount = countedCompactNodes.size;

    const errorTexts = [];
    const errControlRe = /^(Full Error|完整错误信息|Copy error messages|复制错误信息|Agent terminated due to error|Agent 因错误而终止运行)$/i;
    for (let i = tailStart; i < children.length; i++) {
      const block = children[i];
      const alerts = block.querySelectorAll('[role="alert"]');
      for (const el of alerts) {
        if (isInsideMarkdownOrUserText(el)) continue;
        const t = String(el.textContent || '').trim();
        if (t && /error|failed|terminated|错误|失败|终止|中断/i.test(t) && isVisibleEl(el)) errorTexts.push(t);
      }
      const errControls = block.querySelectorAll('button, span, div, p');
      for (const el of errControls) {
        if (el.children.length > 1 || isInsideMarkdownOrUserText(el)) continue;
        const t = String(el.textContent || '').trim();
        if (t && errControlRe.test(t) && isVisibleEl(el)) errorTexts.push(t);
      }
    }
    const errorSig = errorTexts.length > 0 ? `${errorTexts.length}|${errorTexts[errorTexts.length - 1].slice(0, 80)}` : '';

    return { isCompacting, compactCount, errorSig };
  }

  function readActiveInfo(anchorCard, convView) {
    const inputBox = (anchorCard && anchorCard.closest('[data-testid="agent-input-box"]')) || document.querySelector('[data-testid="agent-input-box"]');
    const stopBtn = findStopButton(inputBox);
    const nativeTurn = inspectNativeTurn(convView);
    const isRunning = Boolean(ctx?.metrics?.streaming || nativeTurn.isRunning || stopBtn);
    const hasThinkingTrigger = (() => {
      const triggers = document.querySelectorAll('[data-testid="thinking-collapsible-trigger"]');
      for (const el of triggers) {
        if (!isVisibleEl(el)) continue;
        const text = String(el.textContent || '').trim();
        const cls = typeof el.className === 'string' ? el.className : '';
        if (/^(?:正在思考|思考中?|Thinking(?:\b|$))/i.test(text) || /shimmer|animate-/i.test(cls)) return true;
        if (el.querySelector?.('[class*="shimmer"], [class*="animate-"]')) return true;
      }
      return false;
    })();
    const hasThinkingBlock = Boolean(document.querySelector('[data-testid="thinking-block"][data-streaming="true"]') || hasThinkingTrigger);
    const isThinking = Boolean(
      isRunning &&
      (nativeTurn.hasNativeProps
        ? (nativeTurn.phase === 'thinking' || hasThinkingBlock || ctx?.metrics?.ttftMs === 0)
        : (hasThinkingBlock || ctx?.metrics?.ttftMs === 0))
    );
    const runningTasks = inspectRunningTasks(anchorCard);
    const convSignals = inspectConversationSignals(convView);
    const needsAttention = Boolean(hasTakeoverNotification() || runningTasks.hasBlockedTask || nativeTurn.needsAttention);
    const isVoiceActive = isVoiceModeActive(inputBox);
    const isConducting = Boolean((isRunning && nativeTurn.phase === 'conducting') || runningTasks.isConducting);
    const isBuilding = Boolean(isRunning && nativeTurn.phase === 'building');
    const isTyping = Boolean(isRunning && nativeTurn.phase === 'typing');
    return {
      isRunning,
      isThinking,
      isBuilding,
      isTyping,
      hasBackgroundTasks: runningTasks.hasBackgroundTasks,
      isConducting,
      needsAttention,
      isCompacting: convSignals.isCompacting,
      isVoiceActive,
      hasError: false,
      compactCount: convSignals.compactCount,
      errorSig: convSignals.errorSig,
      hasNativeProps: nativeTurn.hasNativeProps,
      latestCompletedAt: nativeTurn.latestCompletedAt,
      nativeHasError: nativeTurn.hasError,
      nativeHasCanceled: nativeTurn.hasCanceled,
    };
  }

  function syncCrabLayoutMarks(activeCard) {
    const inputBox = (activeCard.closest && activeCard.closest('[data-testid="agent-input-box"]')) || document.querySelector('[data-testid="agent-input-box"]');
    const hasSlash = Boolean(inputBox?.querySelector?.('[role="listbox"], [role="option"], [data-testid="slash-command-menu"]'));
    if (hasSlash) crabState.root?.setAttribute?.('data-ag-cs-slash-open', '1');
    else crabState.root?.removeAttribute?.('data-ag-cs-slash-open');

    const activeTakeoverTargets = new Set();
    if (inputBox) {
      const runningPanel = inputBox.querySelector?.(RUNNING_ITEMS_SELECTOR);
      const hasExpandedRunning = Boolean(runningPanel && isRunningPanelExpanded(runningPanel));
      if (hasExpandedRunning) {
        const hostDiv = runningPanel.parentElement;
        if (hostDiv) activeTakeoverTargets.add(hostDiv);
      } else {
        for (const ch of inputBox.children || []) {
          if (ch.classList?.contains?.('hidden-if-empty') && ch.children?.length > 0) {
            activeTakeoverTargets.add(ch);
          }
        }
        if (activeTakeoverTargets.size === 0) {
          const sideQ = document.querySelector?.('[data-testid="side-question-panel"]');
          if (sideQ && !sideQ.closest?.(SIDE_CONVERSATION_SELECTOR)) {
            activeTakeoverTargets.add(sideQ);
          } else {
            const card = document.querySelector?.('[data-testid="interaction-takeover-card"]');
            if (card && !card.closest?.(SIDE_CONVERSATION_SELECTOR)) activeTakeoverTargets.add(card);
          }
        }
      }
    }
    for (const el of document.querySelectorAll?.('[data-ag-cs-takeover="1"]') || []) {
      if (!activeTakeoverTargets.has(el)) el.removeAttribute('data-ag-cs-takeover');
    }
    for (const el of activeTakeoverTargets) {
      if (el.getAttribute?.('data-ag-cs-takeover') !== '1') el.setAttribute?.('data-ag-cs-takeover', '1');
    }
  }

  function syncCrab() {
    if (destroyed || document.hidden) return;
    const activeCard = findPrimaryCard();
    if (!activeCard) {
      unmountCrab();
      return;
    }
    syncCrabLayoutMarks(activeCard);
    const convView = getMainConversationView();
    const convKey = `${String(window.location.pathname || '')}|${String(window.location.hash || '')}|${convView?.getAttribute?.('data-cascade-id') || ''}`;
    if (crabState.convKey !== convKey || crabState.convView !== convView) {
      crabState.convKey = convKey;
      crabState.convView = convView;
      crabState.baselineReady = false;
      crabState.wasRunning = false;
      crabState.run = null;
      crabState.lastErrorSig = '';
      crabState.lastCompactCount = 0;
      crabState.lastTurnErrorAt = 0;
      countedCompactNodes.clear();
    }
    const activeInfo = readActiveInfo(activeCard, convView);
    let needsStep = false;
    if (!crabState.root) {
      const built = buildCrabNode();
      crabState.root = built.root;
      crabState.sprite = built.sprite;
      crabState.strip = built.strip;
      needsStep = true;
    }
    if (crabState.root.parentElement !== activeCard) {
      if (crabState.anchor) crabState.anchor.removeAttribute('data-ag-cs-crab-anchor');
      activeCard.setAttribute('data-ag-cs-crab-anchor', 'composer');
      activeCard.appendChild(crabState.root);
      crabState.anchor = activeCard;
      needsStep = true;
    }
    const now = Date.now();
    const prevErrorSig = crabState.lastErrorSig;
    if (!crabState.baselineReady) {
      crabState.lastErrorSig = activeInfo.errorSig;
      crabState.lastCompactCount = activeInfo.compactCount;
      crabState.baselineReady = true;
    } else {
      if (activeInfo.errorSig && activeInfo.errorSig !== crabState.lastErrorSig) {
        mascotCore.takeMoment(crabState.stage, 'error', now);
        crabState.lastTurnErrorAt = now;
        needsStep = true;
      }
      crabState.lastErrorSig = activeInfo.errorSig;
      if (activeInfo.compactCount > crabState.lastCompactCount) {
        mascotCore.takeMoment(crabState.stage, 'compacting', now);
        needsStep = true;
      }
      crabState.lastCompactCount = activeInfo.compactCount;
    }

    const isRunning = Boolean(activeInfo.isRunning);
    if (crabState.baselineReady && !crabState.wasRunning && isRunning) {
      crabState.run = {
        startedAt: now,
        endedAt: null,
        fromMetrics: Boolean(ctx?.metrics?.streaming),
      };
    }

    const hasNewError = Boolean(activeInfo.errorSig && activeInfo.errorSig !== prevErrorSig);
    if (!isRunning && crabState.run) {
      const run = crabState.run;
      if (activeInfo.needsAttention || hasNewError || activeInfo.nativeHasError || activeInfo.nativeHasCanceled) {
        if (activeInfo.nativeHasError && !hasNewError && now - crabState.lastTurnErrorAt > 1500) {
          mascotCore.takeMoment(crabState.stage, 'error', now);
          crabState.lastTurnErrorAt = now;
          needsStep = true;
        }
        crabState.run = null;
      } else if (activeInfo.hasNativeProps) {
        run.endedAt = run.endedAt ?? now;
        if (activeInfo.latestCompletedAt >= run.startedAt - 2000) {
          crabState.run = null;
          mascotCore.takeMoment(crabState.stage, 'attention', now);
          needsStep = true;
        } else if (now - run.endedAt > COMPLETION_GRACE_MS) {
          crabState.run = null;
        }
      } else {
        if (run.fromMetrics || now - run.startedAt >= 1000) {
          mascotCore.takeMoment(crabState.stage, 'attention', now);
          needsStep = true;
        }
        crabState.run = null;
      }
    }

    crabState.wasRunning = isRunning;
    const nextLevel = mascotCore.levelFromActiveInfo(activeInfo);
    if (!crabState.stage.level || crabState.stage.level.state !== nextLevel.state) {
      crabState.stage.level = nextLevel;
      needsStep = true;
    }
    if (needsStep || !crabState.stage.current) stepCrab();
  }

  const scheduleFastSync = () => {
    if (destroyed || crabState.fastSyncTimer) return;
    crabState.fastSyncTimer = setTimeout(() => {
      crabState.fastSyncTimer = null;
      syncCrab();
    }, 120);
  };

  const onDocClick = (ev) => {
    if (destroyed || !crabState.anchor) return;
    const target = ev && ev.target;
    const inputBox = (crabState.anchor.closest && crabState.anchor.closest('[data-testid="agent-input-box"]')) || document.querySelector('[data-testid="agent-input-box"]');
    const inComposer = (inputBox && target && typeof inputBox.contains === 'function' && inputBox.contains(target)) ||
      (target && typeof crabState.anchor.contains === 'function' && crabState.anchor.contains(target));
    if (!inComposer) return;
    const stopBtn = findStopButton(inputBox);
    if (stopBtn && target && (target === stopBtn || (typeof stopBtn.contains === 'function' && stopBtn.contains(target)))) {
      crabState.run = null;
    }
    scheduleFastSync();
  };

  const onDocKeydown = (ev) => {
    if (destroyed || !ev) return;
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && String(ev.key || '').toLowerCase() === 'm') {
      scheduleFastSync();
      return;
    }
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing && crabState.anchor) {
      const target = ev.target;
      const inputBox = (crabState.anchor.closest && crabState.anchor.closest('[data-testid="agent-input-box"]')) || null;
      if (target && ((inputBox && inputBox.contains?.(target)) || crabState.anchor.contains?.(target))) {
        scheduleFastSync();
      }
    }
  };

  let lastWakeAt = 0;
  const wakeFromComposer = (ev) => {
    if (destroyed || !crabState.anchor) return;
    const target = ev && ev.target;
    const isNode = typeof Node === 'function' ? target instanceof Node : Boolean(target);
    if (!isNode || !crabState.anchor.contains(target)) return;
    const now = Date.now();
    crabState.stage.quietSince = now;
    if (crabState.stage.asleep) {
      lastWakeAt = now;
      crabState.stage.asleep = false;
      crabState.stage.waking = true;
      stepCrab();
    } else if (crabState.stage.level?.state === 'idle' && now - lastWakeAt >= 350) {
      lastWakeAt = now;
      stepCrab();
    }
  };
  document.addEventListener('click', onDocClick, true);
  document.addEventListener('keydown', onDocKeydown, true);
  document.addEventListener('focusin', wakeFromComposer, true);
  document.addEventListener('input', wakeFromComposer, true);
  const onVisibilityChange = () => {
    if (destroyed) return;
    if (document.hidden) {
      if (crabState.stage.timer) {
        clearTimeout(crabState.stage.timer);
        crabState.stage.timer = null;
      }
      crabState.stage.animation?.pause?.();
    } else {
      crabState.stage.animation?.play?.();
      syncCrab();
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  const pollTimer = setInterval(syncCrab, 900);
  syncCrab();

  const teardown = () => {
    destroyed = true;
    clearInterval(pollTimer);
    document.removeEventListener('click', onDocClick, true);
    document.removeEventListener('keydown', onDocKeydown, true);
    document.removeEventListener('focusin', wakeFromComposer, true);
    document.removeEventListener('input', wakeFromComposer, true);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    unmountCrab();
  };
  window.__ag_teardown_clawd_mascot_fn = teardown;
  if (typeof ctx?.onCleanup === 'function') ctx.onCleanup(teardown);
})(typeof ctx !== 'undefined' ? ctx : (typeof boot !== 'undefined' ? boot : {}));
/* __AG_PLUGIN_CLAWD_MASCOT_END__ */
