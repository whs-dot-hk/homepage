(function () {
  "use strict";

  var RADICALS = {
    a: "日", b: "月", c: "金", d: "木", e: "水", f: "火", g: "土",
    h: "竹", i: "戈", j: "十", k: "大", l: "中", m: "一", n: "弓",
    o: "人", p: "心", q: "手", r: "口", s: "尸", t: "廿", u: "山",
    v: "女", w: "田", x: "難", y: "卜", z: "重"
  };

  var KEY_GROUPS = {
    a: "phil", b: "phil", c: "phil", d: "phil", e: "phil", f: "phil", g: "phil",
    h: "stroke", i: "stroke", j: "stroke", k: "stroke", l: "stroke", m: "stroke", n: "stroke",
    o: "body", p: "body", q: "body", r: "body",
    s: "shape", t: "shape", u: "shape", v: "shape", w: "shape", y: "shape",
    x: "spec", z: "spec"
  };

  var GROUP_NAMES = {
    phil: "哲理 · Philosophy",
    stroke: "筆畫 · Strokes",
    body: "人體 · Body",
    shape: "字形 · Shapes",
    spec: "特殊 · Special"
  };

  var AUX_HINTS = {
    a: "日 · 曰 · 巴", b: "月 · 冂 · 爫", c: "金 · 八 · 丷", d: "木 · 寸 · 也",
    e: "水 · 氵 · 又", f: "火 · 灬 · 小", g: "土 · 士",
    h: "竹 · 丿 · ⺮", i: "戈 · 丶 · 厶", j: "十 · 宀", k: "大 · 乂 · 疒",
    l: "中 · 丨 · 肀", m: "一 · 工 · 厂", n: "弓 · 乙 · 亅",
    o: "人 · 亻 · 𠂉", p: "心 · 忄 · 匕", q: "手 · 扌 · 丰", r: "口",
    s: "尸 · 匚 · 己", t: "廿 · 艹 · 䒑", u: "山 · 凵 · 屮", v: "女 · ㄑ · 巛",
    w: "田 · 囗 · 母", x: "難 · 臼 · 慶", y: "卜 · 亠 · 辶", z: "重 · Collision"
  };

  var WEIGHTS = {
    a: 3, b: 1, c: 3, d: 2, e: 3, f: 2, g: 3, h: 1, i: 1, j: 2, k: 2, l: 2, m: 1,
    n: 1, o: 1, p: 3, q: 4, r: 1, s: 3, t: 2, u: 3, v: 3, w: 4, x: 6, y: 2, z: 8
  };

  var SESSION_N = 10;
  var ACTIVE_SLOT_F = 0.8;

  // --- RFC 7693 BLAKE2b-256 (exact match to pallas_crypto::hash::Hasher::<256>) ---
  var IV = new Uint32Array([
    0xf3bcc908, 0x6a09e667, 0x84caa73b, 0xbb67ae85,
    0xfe94f82b, 0x3c6ef372, 0x5f1d36f1, 0xa54ff53a,
    0xade682d1, 0x510e527f, 0x2b3e6c1f, 0x9b05688c,
    0xfb41bd6b, 0x1f83d9ab, 0x137e2179, 0x5be0cd19
  ]);

  var SIGMA = new Uint8Array([
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
    14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3,
    11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4,
    7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8,
    9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13,
    2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9,
    12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11,
    13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10,
    6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5,
    10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0,
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
    14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3
  ]);

  var bv = new Uint32Array(32);
  var bm = new Uint32Array(32);
  var bblock = new Uint8Array(128);

  function bG(a, b, c, d, ix, iy) {
    var al = bv[a], ah = bv[a + 1];
    var bl = bv[b], bh = bv[b + 1];
    var cl = bv[c], ch = bv[c + 1];
    var dl = bv[d], dh = bv[d + 1];

    var l = (al >>> 0) + (bl >>> 0);
    var h = (ah + bh + (l > 0xffffffff ? 1 : 0)) | 0;
    l = (l >>> 0) + (bm[ix] >>> 0);
    ah = (h + bm[ix + 1] + (l > 0xffffffff ? 1 : 0)) | 0;
    al = l | 0;

    var t = dl ^ al;
    dl = dh ^ ah;
    dh = t;

    l = (cl >>> 0) + (dl >>> 0);
    ch = (ch + dh + (l > 0xffffffff ? 1 : 0)) | 0;
    cl = l | 0;

    var xl = bl ^ cl, xh = bh ^ ch;
    bl = (xl >>> 24) | (xh << 8);
    bh = (xh >>> 24) | (xl << 8);

    l = (al >>> 0) + (bl >>> 0);
    h = (ah + bh + (l > 0xffffffff ? 1 : 0)) | 0;
    l = (l >>> 0) + (bm[iy] >>> 0);
    ah = (h + bm[iy + 1] + (l > 0xffffffff ? 1 : 0)) | 0;
    al = l | 0;

    xl = dl ^ al; xh = dh ^ ah;
    dl = (xl >>> 16) | (xh << 16);
    dh = (xh >>> 16) | (xl << 16);

    l = (cl >>> 0) + (dl >>> 0);
    ch = (ch + dh + (l > 0xffffffff ? 1 : 0)) | 0;
    cl = l | 0;

    xl = bl ^ cl; xh = bh ^ ch;
    bl = (xl << 1) | (xh >>> 31);
    bh = (xh << 1) | (xl >>> 31);

    bv[a] = al; bv[a + 1] = ah;
    bv[b] = bl; bv[b + 1] = bh;
    bv[c] = cl; bv[c + 1] = ch;
    bv[d] = dl; bv[d + 1] = dh;
  }

  function blake2b256(input) {
    var h = new Uint32Array(IV);
    h[0] ^= 0x01010020;
    var len = input.length;
    var pos = 0;

    while (len - pos > 128) {
      for (var i = 0; i < 32; i++) {
        var o = pos + i * 4;
        bm[i] = input[o] | (input[o + 1] << 8) | (input[o + 2] << 16) | (input[o + 3] << 24);
      }
      pos += 128;
      bv.set(h, 0);
      bv.set(IV, 16);
      bv[24] ^= pos;
      for (var r = 0; r < 12; r++) {
        var s = r * 16;
        bG(0, 8, 16, 24, SIGMA[s + 0] * 2, SIGMA[s + 1] * 2);
        bG(2, 10, 18, 26, SIGMA[s + 2] * 2, SIGMA[s + 3] * 2);
        bG(4, 12, 20, 28, SIGMA[s + 4] * 2, SIGMA[s + 5] * 2);
        bG(6, 14, 22, 30, SIGMA[s + 6] * 2, SIGMA[s + 7] * 2);
        bG(0, 10, 20, 30, SIGMA[s + 8] * 2, SIGMA[s + 9] * 2);
        bG(2, 12, 22, 24, SIGMA[s + 10] * 2, SIGMA[s + 11] * 2);
        bG(4, 14, 16, 26, SIGMA[s + 12] * 2, SIGMA[s + 13] * 2);
        bG(6, 8, 18, 28, SIGMA[s + 14] * 2, SIGMA[s + 15] * 2);
      }
      for (var j = 0; j < 16; j++) h[j] ^= bv[j] ^ bv[j + 16];
    }

    bblock.fill(0);
    bblock.set(input.subarray(pos));
    for (var k = 0; k < 32; k++) {
      var off = k * 4;
      bm[k] = bblock[off] | (bblock[off + 1] << 8) | (bblock[off + 2] << 16) | (bblock[off + 3] << 24);
    }
    bv.set(h, 0);
    bv.set(IV, 16);
    bv[24] ^= len;
    bv[28] = ~bv[28];
    bv[29] = ~bv[29];
    for (var r2 = 0; r2 < 12; r2++) {
      var s2 = r2 * 16;
      bG(0, 8, 16, 24, SIGMA[s2 + 0] * 2, SIGMA[s2 + 1] * 2);
      bG(2, 10, 18, 26, SIGMA[s2 + 2] * 2, SIGMA[s2 + 3] * 2);
      bG(4, 12, 20, 28, SIGMA[s2 + 4] * 2, SIGMA[s2 + 5] * 2);
      bG(6, 14, 22, 30, SIGMA[s2 + 6] * 2, SIGMA[s2 + 7] * 2);
      bG(0, 10, 20, 30, SIGMA[s2 + 8] * 2, SIGMA[s2 + 9] * 2);
      bG(2, 12, 22, 24, SIGMA[s2 + 10] * 2, SIGMA[s2 + 11] * 2);
      bG(4, 14, 16, 26, SIGMA[s2 + 12] * 2, SIGMA[s2 + 13] * 2);
      bG(6, 8, 18, 28, SIGMA[s2 + 14] * 2, SIGMA[s2 + 15] * 2);
    }
    var out = new Uint8Array(32);
    for (var wIdx = 0; wIdx < 8; wIdx++) {
      var w = h[wIdx] ^ bv[wIdx] ^ bv[wIdx + 16];
      out[wIdx * 4] = w & 0xff;
      out[wIdx * 4 + 1] = (w >>> 8) & 0xff;
      out[wIdx * 4 + 2] = (w >>> 16) & 0xff;
      out[wIdx * 4 + 3] = (w >>> 24) & 0xff;
    }
    return out;
  }

  var enc = new TextEncoder();

  function stakeOf(code, freq) {
    var s = 0;
    for (var i = 0; i < code.length; i++) {
      s += WEIGHTS[code.charAt(i)] || 1;
    }
    if (s < 1) s = 1;
    if (freq === 1) s *= 2;
    return s;
  }

  function unitY(digest) {
    var n = 0;
    for (var i = 0; i < 7; i++) {
      n = n * 256 + digest[i];
    }
    return (n + 1.0) / 72057594037927936.0;
  }

  function phi(sigma) {
    return sigma <= 0.0 ? 0.0 : 1.0 - Math.pow(1.0 - ACTIVE_SLOT_F, sigma);
  }

  // Packed registered_pool from cj-core (exact 1,388 characters in exact order)
  var POOL_RAW = "三mmm1|丱vlllm0|之ino1|事jlln1|他opd1|以vio1|作oos1|你onf1|來doo1|個owjr1|們oan1|兄rhu1|光fmu1|兩mlbo1|冬hey1|冺imrvp0|净imnsd0|凈imbsd0|凉imyrf0|凓immwd0|凘imtcl0|凛imywf0|分csh1|到mgln1|刱ttshi0|前tbln1|動hgks1|勞ffbks0|北lmp1|南jbtj1|厳fmmjk0|可mnr1|同bmr1|和hdr1|咢rrmms0|問anr1|喾fbhgr0|嗀grhne0|嗧kromb0|噐rrmrr0|嚭grmfr0|囊jbrrv0|囏togrr0|國wirm1|在klg1|地gpd1|執gjkni0|報gjsle0|夏muhe1|多nini1|夝nihqm0|她vpd1|好vnd1|妹vjd1|姐vbm1|姭ksksv0|孁mbrrv0|孩ndyvo0|孫ndhvf1|孷jkmnd0|學hbnd1|定jmyo1|家jmso1|實jwjc1|對tgdi1|尰kuhjg0|就yfiku1|峱khngu0|嵇hdiuu0|帎lblbu0|帔lbdhe0|帙lbhqo0|帧lbybo0|帪lbmmv0|帯tjblb0|帱lbqki0|帻lbqmo0|帽lbabu0|幁lbmbc0|幊lbmbc0|幍lbbhx0|幩lbjtc0|幫gihab0|幰lbjqp0|廵nkvvv0|建nklq1|廽nkwsl0|弟cnlh1|彙vmbwd0|彪ynhhh0|彲mphhh0|彿holln0|征homym0|待hogdi0|徆homcw0|後hovie1|得hoami1|徜hofbr0|徟hobgr0|徤honkq0|徫hodmq0|徱homwf0|徶hofbk0|徻hooma0|徿hoybp0|忁hoaue0|想dup1|意ytap1|愛bbpe1|成ihs1|所hshml1|扆hsyhv0|斋ykmbl0|斍ykbuu0|斬jjhml0|断vdhml0|斮tahml0|新ydhml1|斳tmhml0|斴fqhml0|方yhs1|於ysoy1|旂ysohl0|旈ysyiu0|旉ibyhs0|旌ysohm0|旐ysolo0|旝ysooa0|星ahqm1|春qka1|是amyo1|時agdi1|會omwa1|朄lldwf0|樂vid1|樣dtge1|檒ddhni0|檾ffbdd0|正mylm1|歪mfmym0|歱ymhjg0|歳ymihf0|歶ypwlb0|殁mnhne0|殚mncwj0|殴skhne0|殶yghne0|殻gnhne0|殼gnhne0|殾jahne0|毁hmhne0|毂gqhne0|毈hhsle0|毊gehkb0|母wyi1|毙ppmnp0|毱hupfd0|毻kbhqu0|氀lvhqu0|氁hutak0|氃yghqu0|氇hunwa0|民rvp1|氣onfd1|氩onmtc0|氪onjru0|氫onmvm0|氰onqmb0|氳onwot0|沒ene1|法egi1|潁pembc0|為iknf1|無otf1|然bkf1|煢ffbnj0|爮hopru0|爹cknin0|牌llhwj0|牍lljnk0|牒llptd0|牔llibi0|牖llhsb0|牘llgwc0|牦hqhqu0|物hqphh1|特hqgdi0|牺hqmcw0|牾hqmmr0|犃hqytr0|犄hqkmr0|犋hqbmc0|犌hqrse0|犗hqjqr0|犞hqhkb0|犥hqipf0|犽khmvh0|狁khihu0|狍khpru0|狓khdhe0|狢khher0|狰khnsd0|狱khivk0|狳khomd0|狴khppg0|狶khkkb0|狿khnkm0|猍khdoo0|猞khomr0|猟khfhn0|猰khqhk0|猳khrse0|猴khonk0|猵khhsb0|猼khibi0|猿khgrv0|獀khhxe0|獅khhrb0|獉khqkd0|獓khgsk0|獙khfbk0|獝khnhb0|獟khggu0|獢khhkb0|獬khnbq0|獮khmfb0|獯khhgf0|獹khypt0|玔mglll0|玙mgysm0|玡mgmvh0|玩mgmmu0|玻mgdhe0|珁mgmvn0|珉mgrvp0|珝mgsmm0|珤mgoju0|珨mgomr0|珶mgcnh0|現mgbuu1|琅mgiav0|理mgwg1|琍mghdn0|琙mgirm0|琛mgbcd0|琜mgdoo0|琨mgapp0|琫mgqkq0|琼mgyrf0|琿mgbjj0|瑅mgamo0|瑈mgnhd0|瑍mgnbk0|瑚mgjrb0|瑤mgbou0|瑥mgabt0|瑦mghrf0|瑧mgqkd0|瑨mgmca0|瑮mgmwd0|瑵mgeii0|瑶mgbou0|瑼mgjii0|瑽mghoo0|瑾mgtlm0|璆mgsmh0|璉mgyjj0|璍mgtmj0|璏mgvmp0|璐mgrmr0|璔mgcwa0|璖mgesd0|璘mgfdq0|璜mgtlc0|璤mgjip0|璨mgyed0|璮mgywm0|璱mgmgh0|璴mgddo0|璶mglmt0|璺hbmgi0|璻mgsmj0|璼mgsit0|瓅mgvid0|瓌mgywv0|瓐mgypt0|瓔mgbcv0|瓕nbmgi0|瓖mgyrv0|瓘mgtrg0|瓛mgybk0|瓠kshvo0|瓥holii0|瓯skmvn0|瓰mncsh0|瓽fbrmn0|甀hmmvn0|甐fqmvn0|甒ofmvn0|甓sjmvn0|甖bcmvn0|甞fbrtm0|生hqm1|産yhhqm0|當fbrw1|疆ngmwm0|疏nmyiu0|疑pknio0|癹nohne0|登nomrt0|發nonhe1|皊haoii0|皖hajmu0|皗habgr0|皛hahaa0|皞hahaj0|皫haipf0|皬hambg0|皴iedhe0|皵tadhe0|皽ymdhe0|皾gcdhe0|盫ormwt0|眊buhqu0|看hqbu1|眐bumym0|眖burhu0|眣buhqo0|眧bushr0|眨buhio0|眶busmg0|眾wlooo0|睂olmbu0|睉buoog0|睎bukkb0|睛buqmb0|睜bubsd0|睠bufqu0|睧buhpa0|睫bujlo0|睱burse0|睲buahm0|睼buamo0|瞅buhdf0|瞋bujbc0|瞏wlgrv0|瞑bubac0|瞓buyrl0|瞕buytj0|瞛buhoo0|瞝buyub0|瞣bullp0|瞫bumwj0|瞰bumjk0|瞱butmj0|瞴buotf0|瞷buana0|瞺buoma0|瞾bujcm0|矈buhas0|矊buvfb0|矒butwu0|矓buybp0|矚busei0|知okr1|矰okcwa0|矾mrhni0|砊mryhn0|砌mrpsh0|砎mroll0|砜mrhnk0|砢mrmnr0|砨mrhsn0|砩mrlln0|砲mrpru0|砺mrmms0|硃mrhjd0|硄mrfmu0|硏mrmjj0|硨mrjwj0|硬mrmlk0|硭mrtyv0|硹mrdci0|碀mrbsd0|碂mrjmf0|碇mrjmo0|碉mrbgr0|碎mryoj0|碙mrbtu0|碡mrqmy0|碦mrjhr0|碨mrwmv0|碩mrmbc0|碶mrqhk0|碸mrhni0|碹mrjmm0|確mrobg0|磂mrhhw0|磃mrhyn0|磆mrbbb0|磎mrbvk0|磒mrrbc0|磖mrsma0|磰mrttr0|磴mrnot0|磽mrggu0|礄mrhkb0|礅mrydk0|礏mrtcd0|礑mrfbw0|礖mrhxc0|礚mrtgt0|礝mrmbb0|礞mrtbo0|礣mrtwi0|礥mrsec0|礧mrwww0|礩mrhlc0|礪mrmtb0|礴mrtei0|礵mrmbu0|祃ifnvm0|祈ifhml0|祠ifsmr0|祣ifohv0|票mwmmf0|祩ifhjd0|祪ifnmu0|祬ifmig0|祲ifsme0|祸ifrob0|禔ifamo0|禝ifwce0|禡ifsqf0|禢ifasm0|秀hdnhs0|秋hdf1|秎hdcsh0|秐hdmmi0|秛hddhe0|秤hdmfj0|秳hdhjr0|秴hdomr0|程hdrhg0|稛hdwhd0|稢hdirm0|種hdhjg1|稵hdtvi0|稷hdwce0|稼hdjmo0|稽hdiua0|穁hdtsj0|穆hdhah0|穎pdmbc0|穘hdggu0|穛hdogf0|穝hdase0|穟hdyto0|穢hdymh0|穤hdmbb0|穮hdipf0|窃jcpsh0|窉jcmob0|窔jcyck0|窘jcskr0|窙jcjkd0|窢jcirm0|窣jcyoj0|窳jchoo0|窵jchaf0|窸jchdp0|窿jcnlm0|竄jchxv0|竞ytrhu0|竢ytiok0|竣ytice0|竨ytyaj0|粞fdmcw0|精fdqmb0|糆fdmwl0|糌fdhoa0|糍fdtvi0|糕fdtgf0|糛fdfbg0|糝fdiih0|糧fdamg0|糮fdsit0|糸vif1|紅vfm1|級vfnhe0|素qmvif0|紨vfodi0|紪vfymp0|紴vfdhe0|紼vflln0|紾vfohh0|絏vflwp0|絞vfyck0|絡vfher0|絥vfoik0|絩vflmo0|絵vfomi0|絾vfihs0|綄vfjmu0|綌vfcor0|綎vfnkg0|綐vfcru0|經vfmvm1|綖vfnkm0|綘vfhej0|続vfgbu0|綜vfjmf0|綩vfjnu0|綪vfqmb0|綰vfjrr0|緉vfmlb0|緙vftlj0|緡vfrpa0|編vfhsb0|緫vfpkp0|緬vfmwl0|緶vfomk0|縉vfmca0|縊vftct0|縌vfytu0|縔vfeed0|縗vfywv0|縘vfbvk0|縥vfqkd0|縦vfhoo0|縩vfbof0|縱vfhoo0|縴vfyvq0|縺vfyjj0|縼vfyso0|縿vfiih0|繀vfuog0|繖vftbk0|繛qfyaj0|繜vftwi0|繝vfanb0|繣vflgm0|繲vfnbq0|繵vfywm0|繷vftwv0|繹vfwlj0|繺vfnkf0|纁vfhgf0|纇ffmbc0|纉vfqoc0|纋vfmbe0|纒vfiwg0|纖vfoim0|纨vmkni0|纫vmshi0|绂vmike0|绖vmmig0|绨vmcnh0|绩vmqmo0|绪vmjka0|综vmjmf0|绽vmjmo0|缂vmtlj0|缇vmamo0|缋vmlmo0|缎vmhje0|编vmisb0|缙vmmca0|缟vmyrb0|缡vmyub0|缥vmmwf0|缧vmwvf0|缪vmsmh0|缵vmhuo0|罆ouwjc0|罇outwi0|罌bcoju0|罎ouami0|罚wlivn0|罛wlhvo0|罤wlcnh0|罦wlbnd0|罫wlggy0|罬wleee0|罼wlwtj0|羁wltjm0|美tgk1|羏tqhhh0|羒tqcsh0|羛tglln0|義tghqi0|羮tgfmo0|羱tqmhf0|翏smohh0|翐smhqo0|翓grsmm0|翗nnsmm0|翚smbkq0|翭smonk0|翱hjsmm0|翵smhaf0|翷fqsmm0|翽yhsmm0|翾wvsmm0|老jkp1|耄jphqu0|而mbll1|耡qdbms0|耢qdtbs0|耣qdomb0|耩qdttb0|聝sjirm0|聢sjjmo0|聦sjpkp0|聫sjvik0|聭sjhui0|聲gesj1|聴sjjwp0|聵sjlmc0|聸sjncr0|聺sjjbf0|聽sgjwp0|能ibpp1|脅ksksb0|自hbu1|舒ornin0|舖orijb0|舷hyyvi0|艉hyshu0|艎hyhag0|艛hyllv0|艥hyrji0|艦hysit0|艫hyypt0|色nau1|艳qjnau0|艶ttnau0|花top1|草taj1|著tjka1|虖yphfd0|虤ynypn0|蚘liiku0|蛁lishr0|蛃limob0|蛈lihqo0|蛚limnn0|蛛lihjd0|蛡lismm0|蛤liomr0|蛥linin0|蛧libkk0|蛫linmu0|蛮yclmi0|蛻licru0|蛿lioir0|蜙lidci0|蜢lindt0|蜧lihsk0|蜳liyrd0|蜵lilxl0|蝁mmlmi0|蝈liwmi0|蝑linob0|蝗lihag0|蝞liahu0|蝠limrw0|蝤litcw0|蝬liuce0|蝶liptd0|蝹liabt0|蝻lijbj0|蝾litbd0|螋lihxe0|螛lijqr0|螟libac0|螬litwa0|螲lijcg0|蟂lihad0|蟃liawe0|蟄gilmi0|蟅liitf0|蟌lihwp0|蟏litll0|蟗jbuui0|蟙liyia0|蟠lihdw0|蟡libhf0|蟣livii0|蟦lijtc0|蟫limwj0|蟱liotf0|蟻litgi0|蟿jelmi0|蠌liwlj0|蠍liavo0|蠖litoe0|蠙lijmc0|蠝liwww0|蠟livvv0|蠢qalii0|蠣limtb0|蠬liybp0|蠷libug0|衁yvhbt0|衂htshi0|衊httwi0|行hommn1|衒hoyin0|衔hoopn0|衖hotcn0|衘hoomn0|衝hohgn0|衮ycihv0|袈kryhv0|袞ycrhv0|裚qlyhv0|裡lwg1|褧sfyhv0|褩heyhv0|褮ffbyv0|西mcw1|要mwv1|覈mwhsk0|見buhu1|覒hubuu0|覘yrbuu0|親ydbuu0|覬utbuu0|覷ycbuu0|覿gcbuu0|规qobhu0|觇yrbhu0|觊uubhu0|觎onbhu0|觑ycbhu0|觕hqnbg0|觞nbonh0|觪nbytj0|觮nbnme0|觰nbjka0|觲nbtgq0|觴nboah0|言ymmr1|訜yrcsh0|訦yrlbu0|訧yriku0|訶yrmnr0|診yrohh0|証yrmym0|詆yrhpm0|詇yrlbk0|詨yryck0|詯yrhbu0|詺yrnir0|詽yrmjj0|誊fqymr0|誔yrnkg0|誩yrymr0|說yrcru1|誫yrmmv0|誳yrsuu0|誴yrjmf0|誺yrdoo0|調yrbgr0|諂yrnhx0|諐ouymr0|諑yrmso0|諘yrqmv0|諙yrhpa0|諠yrjmm0|諨yrmrw0|諯yrumb0|諷yrhni0|諺yryhh0|諽yrtlj0|諿yrrsj0|謁yrapv0|謍ffbyr0|謏yrhxe0|謒yroir0|謓yrjbc0|謔yrypm0|謟yrbhx0|謠yrbou0|謡xyrbo0|謯xyryp0|謶yritf0|譀yrmjk0|證yrnot0|譌yrbhf0|譧yritc0|譩yrytp0|譴yrylr0|譼swymr0|讂yrnbe0|讈yrmhm0|讉yrylc0|讖yroim0|讗yruob0|讘yrsjj0|讙yrtrg0|讜yrfbf0|讝yrrrk0|设ivhne0|诃ivmnr0|诌ivnsm0|诏ivshr0|诐ivdhe0|诗ivgdi0|诤ivnsd0|诧ivjhp0|语ivmmr0|谅ivyrf0|谆ivyrd0|谉ivjll0|谑ivypm0|谟ivtak0|谭ivmwj0|谲ivnhb0|谸hjcor0|谺crmvh0|谽croir0|豁jrcor0|豍mthwj0|豏mttxc0|豛mohne0|豢fqmso0|豥moyvo0|豨mokkb0|豮mojto0|豱moabt0|豵mohoo0|豷mogbt0|貂bhshr0|貆bhmam0|貏bhhwj0|貕bhbvk0|貛bhtrg0|貥bcyhn0|貴lmbuc0|貶bchio0|貸opbuc0|費lnbuc0|貿hhbuc0|賋bcyck0|賕bcije0|賖bcomd0|賢sebuc0|賴dlnbc0|賶bcoir0|賷jbbuc0|賹bctct0|贊hubuc0|贏ynbuc0|贒spbuc0|贘bcfbc0|贙xynbu0|赋bompm0|赌bojka0|赐boaph0|赙boibi0|赜slqmo0|赠bocwa0|赣yjheo0|赩gcnau0|走gyo1|起goru1|趁goohh0|趐gosmm0|趘goshu0|趰gomfb0|趱gohuo0|趸msryo0|趽rmyhs0|趾rmylm0|跋rmike0|跞rmhvd0|跫mnryo0|跽rmsup0|踂rmsju0|踅qlryo0|踊rmnib0|踋rmgil0|踠rmjnu0|踤rmyoj0|踧rmyfe0|踪rmjmf0|踭rmnsd0|踮rmiyr0|踴rmnbs0|踻rmbbr0|踼rmamh0|蹄rmybb0|蹊rmbvk0|蹍rmstv0|蹣rmtlb0|蹤rmhoo0|蹯rmhdw0|蹴rmyfu0|蹷moryo0|蹸rmfdq0|蹹rmorm0|躀rmwjc0|躌rmotq0|躢rmanm0|躤rmtqa0|躧rmmmp0|身hxh1|躲hhhnd0|躵hhsip0|躾hhtgk0|軃hhrrj0|軈hhiop0|車jwj1|軓jjhni0|軡jjoin0|転jjmmi0|軧jjhpm0|軮jjlbk0|軰lpjwj0|軻jjmnr0|輈jjhby0|載jijwj0|輓jjnau0|輝fubjj0|輟jjeee0|輤jjqmb0|輦qojwj0|輻jjmrw0|輾jjstv0|轅jjgrv0|轌jjmbm0|轎jjhkb0|轙jjtgi0|轣jjmhm0|轷kqhfd0|轻kqnom0|较kqyck0|辄kqsju0|辅kqijb0|辆kqmob0|辎kqvvw0|辟srytj0|辨yjilj0|辯yjyrj0|這yymr1|過ybbr1|道ythu1|還ywlv1|邕vvrau0|那sqnl1|部yrnl1|都janl1|鄉vhiil0|酵mwjkd0|酻mwbnd0|酼mwyiu0|醄mwpou0|醌mwapp0|醘mwgit0|醚mwyfd0|醣mwilr0|醦mwiih0|醯mwyit0|醴mwtwt0|醹mwmbb0|醿mwidf0|钏oplll0|钤opoin0|钸opklb0|铄ophvd0|铐opjks0|铖opihs0|铙opjpu0|铚opmig0|铢ophjd0|铫oplmo0|铬opher0|铻opmmr0|铽opipp0|锈ophds0|锒opiav0|锓opsme0|锢opwjr0|锭opjmo0|锼ophxe0|锿opyrv0|镁optgk0|镇opjbc0|镑opybs0|镔opjoc0|镚opubb0|镠opsmh0|镤optco0|镥opnwa0|镦opydk0|镫opnot0|镮opwlv0|镶opyrv0|長smv1|镻sihqo0|開anmt1|閮annkg0|閲ancru0|闌andwf0|闏anhni0|闐anjbc0|闝anbck0|阂lsyvo0|阅lscru0|阆lsiav0|阌lsbbe0|阍lshpa0|阒lsbuk0|阔lsehr0|阕lsnok0|阮nlmmu0|阯nlylm0|防nlyhs0|阶nloll0|阺nlhpm0|陁nlopd0|陇nlikp0|陉nlnom0|陓nlkms0|陘nlmvm0|陠nlijb0|陡nlgyo0|陫nllmy0|陹nlhta0|陻nlmwg0|陾nlmbk0|陿nlsko0|隉nlhxg0|階nlppa0|隔nlmrb0|隙nlfaf0|隨nlykb0|隭nlmbb0|隰nlavf0|隲nlfhf0|雘bytoe0|雧ogogd0|雨mlby1|雮mbhqu0|雰mbcsh0|雺mbnih0|電mbwu1|霆mbnkg0|霌mbbgr0|霐mbeni0|霒mioin0|霔mbeyg0|霗mbeoi0|霚mbnhk0|霣mbrbc0|露mbrmr0|霹mbsrj0|靁mbwww0|靅milnc0|靋mbemm0|靐mwmww0|靑qmblm0|青qmb1|靓qbbhu0|靔qbomn0|靟lyhqu0|靠hgrly0|靡iclmy0|面mwsl1|靳tjhml0|鞁tjdhe0|鞉tjlmo0|鞏mntlj0|鞐tjymy0|鞚tjjcm0|鞞tjhwj0|鞠tjpfd0|鞡tjqyt0|鞧tjtcw0|鞨tjapv0|鞪nktlj0|鞫tjpyr0|鞰tjabt0|鞲tjttb0|韀tjixf0|韞dqabt0|韧qsshi0|韫qsabt0|頌cimbc0|頒chmbc0|頚egmbc0|頝ykmbc0|頡grmbc0|頬ktmbc0|頭mtmbc1|頽hnmbc0|顃ffmbc0|顄uembc0|顆wdmbc0|顊hjmbc0|顓ubmbc0|顜tbmbc0|類fkmbc0|顡xyomb0|顫ymmbc0|顴tgmbc0|顶mnmbo0|顽mumbo0|颈nmmbo0|颉grmbo0|颋ngmbo0|颍pembo0|颎pfmbo0|颐slmbo0|题aombo0|颛ubmbo0|颜xyhmb0|颞sembo0|颣ffmbo0|風hnhli1|颲hnmnn0|颴hnono0|颽uthni0|飄mfhni0|飑hnpru0|食oiav1|飨vhoiv0|餁oiohg0|餂oihjr0|餆oilmo0|餋fqoiv0|餓oihqi0|餡oinhx0|館oijrr0|餸oiytk0|餺oiibi0|餽oihui0|餾oihhw0|饅oiawe0|饆oiwtj0|饉oitlm0|饏mkoiv0|饒oiggu0|饓oifbd0|饞oinri0|饬nvoks0|饸nvomr0|馅nvnhx0|馊nvhxe0|馌nvgit0|馍nvtak0|馐nvtqg0|馑nvtlm0|馕nvjbv0|馗knthu0|馠haoir0|馥haoae0|馪hajmc0|馬sqsf1|駖sfoii0|駚sflbk0|駡rrsqf0|駣sflmo0|駦fqsqf0|駸sfsme0|駺sfiav0|駼sfomd0|騏sftmc0|験sfomo0|騖nksqf0|騗hbsqf0|騙sfhsb0|騚sftbn0|騝sfnkq0|騡sfhae0|騪sfhxe0|騴sfajv0|騷sfeii0|騹sftlm0|驄sfhwp0|驉sfypc0|驎sffdq0|驓sfcwa0|驔sfmwj0|驘ynsqf0|驝sfgbd0|驟sfseo0|驤sfyrv0|驦sfmbu0|驯nmlll0|骁nmjpu0|骆nmher0|骏nmice0|骔nmjmf0|骕nmlll0|骗nmisb0|骘nhnvm0|骦nmmbu0|骧nmyrv0|骫bbkni0|骱bboll0|骳bbdhe0|骹bbyck0|髆bbibi0|髈bbybs0|髑bbwli0|高yrbr1|髚ybyhn0|髥shbmm0|髦shhqu0|髨shmmu0|髺shhjr0|髼shhej0|鬀shcnh0|鬈shfqu0|鬚shhhc0|鬞shtwv0|鬣shvvv0|鬧lnylb0|鬸mbhhw0|魊hiirm0|魕hivii0|魚nwf1|魧nfyhn0|魴nfyhs0|魾nfmfm0|鮃nfmfj0|鮍nfdhe0|鮑nfpru0|鮙nfsmm0|鮛nfymf0|鮡nflmo0|鮬nfkms0|鮽nfomd0|鯎nfihs0|鯒nfnib0|鯜nfytv0|鯢nfhxu0|鯨nfyrf0|鯩nfomb0|鯫nfsje0|鯳nfihi0|鯶nfbjj0|鯸nfonk0|鰄nfihv0|鰈nfptd0|鰖nfkmb0|鰥nfwle0|鰫nfjcr0|鰮nfwot0|鰯nfnmm0|鰰nfifl0|鰲gknwf0|鰴houfk0|鱄nfjii0|鱊nfnhb0|鱕nfhdw0|鱙nfggu0|鱟hbnwf0|鱤nfirp0|鱱nfmtb0|鱺nfmmp0|鱿nmiku0|鲏nmdhe0|鲝tqnwm0|鲞fqnwm0|鳂nmwmv0|鳄nmrrs0|鳅nmhdf0|鳎nmasm0|鳏nmwle0|鳐nmbou0|鳕nmmbs0|鳗nmawe0|鳘oknwm0|鳥hayf1|鳱mjhaf0|鳵njhaf0|鳶iphaf0|鳺qohaf0|鳼xxykh0|鳽mthaf0|鴅byhaf0|鴍xxxyk0|鴐krhaf0|鴔hohaf0|鴛nuhaf0|鴤hfhey0|鴨wlhaf0|鴲pahaf0|鴳jvhaf0|鴺knhaf0|鴽vrhaf0|鴾iqhaf0|鵅hrhaf0|鵇oqhaf0|鵒crhaf0|鵡mmhaf0|鵫yjhaf0|鵱gghaf0|鵵nihaf0|鵺xxxyb0|鵼jmhaf0|鵾aphaf0|鵿hfaht0|鶁yfhaf0|鶈jvhaf0|鶉ydhaf0|鶋srhaf0|鶦jbhaf0|鶧tkhaf0|鶩nkhaf0|鶬orhaf0|鶰rchaf0|鶴jghaf0|鶷jrhaf0|鶺fbhaf0|鶾jjohf0|鷄bkhaf0|鷔gkhaf0|鷞kkhaf0|鷟xykha0|鷫lxhaf0|鷽hbhaf0|鸅wjhaf0|鸆xxxya0|鸉dhhaf0|鸍mbhaf0|鸓wwhaf0|鸔hfate0|鸢ippym0|鸧oupym0|鸮rspym0|鸴fbpym0|鸷qipym0|鸸mbpym0|鹄hrpym0|鹎hjpym0|鹖avpym0|鹚tipym0|鹛aupym0|鹞bupym0|鹟cmpym0|鹢ttpym0|鹩kfpym0|鹹ywihr0|麅ippru0|麒iptmc0|麔iphor0|麜ipmwd0|麳jedoo0|麶jeyub0|麼icvi1|黃tmlc1|黑wgf1|黖wfmvu0|黩wfjnk0|黯wfyta0|黲wfiih0|黴houfk0|黼tbijb0|鼁girxu0|鼊sjrxu0|鼕gehey0|鼦hvshr0|鼪hvhqm0|鼯hvmmr0|鼲hvbjj0|鼵hvjck0|齃hlapv0|齅hlhuk0|齏yxlsm0|齒ymuoo0|齖yumvh0|齠yushr0|齢xxyuo0|齧qhymu0|齴yuyhh0|齵yuwlb0|齺yupuu0|齾ykymu0|龄xyuoi0|龆xyush0|龇xyuym0|龍ybysp0|龛orikp0";

  function unpackPool() {
    var parts = POOL_RAW.split("|");
    var out = new Array(parts.length);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      var chars = Array.from(p);
      var h = chars[0];
      var f = chars[chars.length - 1] === "1" ? 1 : 0;
      var c = chars.slice(1, chars.length - 1).join("");
      out[i] = {
        h: h,
        c: c,
        n: c.length,
        f: f,
        hb: enc.encode(h),
        cb: enc.encode(c),
        stake: stakeOf(c, f)
      };
    }
    return out;
  }

  function elect(pool, dayKey, n, round, usedSet) {
    var etaStr = "ouroboros|cangjie-daily|" + dayKey;
    if (round > 0) etaStr += "|extra=" + round;
    var eta = blake2b256(enc.encode(etaStr));
    var live = new Int32Array(pool.length);
    var total = 0;
    for (var i = 0; i < pool.length; i++) {
      var w = usedSet.has(pool[i].h) ? 0 : pool[i].stake;
      live[i] = w;
      total += w;
    }
    var lesson = [];
    var slot = 0;
    var guard = 0;
    var vrfBuf = new Uint8Array(96);
    vrfBuf.set(eta, 0);
    vrfBuf.set(enc.encode("|vrf|s="), 32);

    while (lesson.length < n && total > 0 && guard < 20000) {
      slot++;
      guard++;
      var slotBytes = enc.encode(String(slot) + "|");
      vrfBuf.set(slotBytes, 39);
      var baseOff = 39 + slotBytes.length;
      var bestI = -1;
      var bestY = 2.0;
      for (var j = 0; j < pool.length; j++) {
        var ada = live[j];
        if (ada <= 0) continue;
        var g = pool[j];
        var off = baseOff;
        vrfBuf.set(g.hb, off);
        off += g.hb.length;
        vrfBuf[off++] = 124; // '|'
        vrfBuf.set(g.cb, off);
        off += g.cb.length;
        var y = unitY(blake2b256(vrfBuf.subarray(0, off)));
        if (y < phi(ada / total) && y < bestY) {
          bestY = y;
          bestI = j;
        }
      }
      if (bestI >= 0) {
        total -= live[bestI];
        live[bestI] = 0;
        lesson.push(pool[bestI]);
      }
    }
    return lesson;
  }

  function formatDayKey(dateObj) {
    var y = dateObj.getFullYear();
    var m = String(dateObj.getMonth() + 1).padStart(2, "0");
    var d = String(dateObj.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + d;
  }

  function parseDayKey(key) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
    if (!m) return new Date();
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function shiftDayKey(key, deltaDays) {
    var d = parseDayKey(key);
    d.setDate(d.getDate() + deltaDays);
    return formatDayKey(d);
  }

  function radicalFor(ch) {
    var k = String(ch || "").toLowerCase();
    return RADICALS[k] || k.toUpperCase();
  }

  function slotsCode(slots) {
    var last = 0;
    for (var i = slots.length - 1; i >= 0; i--) {
      if (slots[i]) {
        last = i + 1;
        break;
      }
    }
    var out = "";
    for (var j = 0; j < last; j++) {
      out += slots[j] ? slots[j] : "\0";
    }
    return out;
  }

  function selectLinear(el) {
    if (!window.getSelection || !document.createRange) return;
    var sel = window.getSelection();
    if (!sel) return;
    var range = document.createRange();
    try {
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (_) {}
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // =========================================================================
  // 1. DAILY PRACTICE APP (#cj-app)
  // =========================================================================
  function initPracticeApp(root) {
    var pool = unpackPool();
    var todayKey = formatDayKey(new Date());

    var state = {
      dayKey: todayKey,
      screen: "play", // "play" | "pause" | "over"
      cardN: 0,
      buffers: [],
      carets: [],
      done: [],
      hintOn: [],
      flash: [],
      extraRound: 0,
      listOffset: 0,
      used: new Set(),
      lesson: [],
      kbHold: true
    };

    var typeBox = root.querySelector("#cj-type-input");
    var listEl = root.querySelector("#cj-list");
    var dateLabelEl = root.querySelector("#cj-date-label");
    var prevDayBtn = root.querySelector("#cj-prev-day");
    var todayBtn = root.querySelector("#cj-today-btn");
    var nextDayBtn = root.querySelector("#cj-next-day");
    var roundPillEl = root.querySelector("#cj-round-pill");
    var solvedPillEl = root.querySelector("#cj-solved-pill");
    var rangeLabelEl = root.querySelector("#cj-range-label");
    var progressFillEl = root.querySelector("#cj-progress-fill");
    var moreBtn = root.querySelector("#cj-more-btn");
    var revealBtn = root.querySelector("#cj-reveal-btn");
    var resetBtn = root.querySelector("#cj-reset-btn");
    var pauseOverlay = root.querySelector("#cj-pause-overlay");
    var resumeBtn = root.querySelector("#cj-resume-btn");
    var bannerEl = root.querySelector("#cj-complete-banner");
    var bannerMoreBtn = root.querySelector("#cj-banner-more");
    var studyGlyphEl = root.querySelector("#cj-study-glyph");
    var studyMetaEl = root.querySelector("#cj-study-meta");
    var studyCodeEl = root.querySelector("#cj-study-code");
    var keyHoverEl = root.querySelector("#cj-key-detail");

    function storageKey(dk) {
      return "whs_cj_daily_v1_" + dk;
    }

    function saveSession() {
      try {
        var payload = {
          extraRound: state.extraRound,
          listOffset: state.listOffset,
          used: Array.from(state.used),
          lessonH: state.lesson.map(function (g) { return g.h; }),
          cardN: state.cardN,
          buffers: state.buffers,
          carets: state.carets,
          done: state.done,
          hintOn: state.hintOn,
          screen: state.screen === "pause" ? "play" : state.screen
        };
        sessionStorage.setItem(storageKey(state.dayKey), JSON.stringify(payload));
      } catch (_) {}
    }

    function loadSession(dk) {
      try {
        var raw = sessionStorage.getItem(storageKey(dk));
        if (!raw) return false;
        var parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.lessonH) || !parsed.lessonH.length) return false;
        var byH = new Map();
        for (var i = 0; i < pool.length; i++) byH.set(pool[i].h, pool[i]);
        var restoredLesson = [];
        for (var j = 0; j < parsed.lessonH.length; j++) {
          var g = byH.get(parsed.lessonH[j]);
          if (!g) return false;
          restoredLesson.push(g);
        }
        state.dayKey = dk;
        state.lesson = restoredLesson;
        state.extraRound = Number(parsed.extraRound) || 0;
        state.listOffset = Number(parsed.listOffset) || 0;
        state.used = new Set(Array.isArray(parsed.used) ? parsed.used : restoredLesson.map(function (x) { return x.h; }));
        var n = restoredLesson.length;
        state.cardN = Math.min(n - 1, Math.max(0, Number(parsed.cardN) || 0));
        state.buffers = Array.isArray(parsed.buffers) && parsed.buffers.length === n
          ? parsed.buffers
          : restoredLesson.map(function () { return ["", "", "", "", ""]; });
        state.carets = Array.isArray(parsed.carets) && parsed.carets.length === n
          ? parsed.carets
          : restoredLesson.map(function () { return 0; });
        state.done = Array.isArray(parsed.done) && parsed.done.length === n
          ? parsed.done
          : restoredLesson.map(function () { return false; });
        state.hintOn = Array.isArray(parsed.hintOn) && parsed.hintOn.length === n
          ? parsed.hintOn
          : restoredLesson.map(function () { return false; });
        state.flash = restoredLesson.map(function () { return null; });
        state.screen = parsed.screen === "over" ? "over" : "play";
        return true;
      } catch (_) {
        return false;
      }
    }

    function freshRows(n) {
      state.cardN = 0;
      state.buffers = [];
      state.carets = [];
      state.done = [];
      state.hintOn = [];
      state.flash = [];
      for (var i = 0; i < n; i++) {
        state.buffers.push(["", "", "", "", ""]);
        state.carets.push(0);
        state.done.push(false);
        state.hintOn.push(false);
        state.flash.push(null);
      }
    }

    function startDay(dk, ignoreSaved) {
      state.dayKey = dk;
      if (!ignoreSaved && loadSession(dk)) {
        renderAll();
        return;
      }
      var first = elect(pool, dk, SESSION_N, 0, new Set());
      state.used = new Set();
      for (var i = 0; i < first.length; i++) state.used.add(first[i].h);
      state.lesson = first;
      state.extraRound = 0;
      state.listOffset = 0;
      state.screen = "play";
      freshRows(first.length);
      saveSession();
      renderAll();
    }

    function moreTen() {
      var r = state.extraRound + 1;
      var next = elect(pool, state.dayKey, SESSION_N, r, state.used);
      if (!next.length) return;
      state.extraRound = r;
      state.listOffset = state.used.size;
      for (var i = 0; i < next.length; i++) state.used.add(next[i].h);
      state.lesson = next;
      state.screen = "play";
      freshRows(next.length);
      saveSession();
      renderAll();
      keepKb(false);
    }

    function pinInputToSlot(row, slot) {
      if (!typeBox) return;
      var node = root.querySelector('[data-cj-slot="' + row + '-' + slot + '"]');
      if (!node || !typeBox.parentElement) return;
      var rect = node.getBoundingClientRect();
      var pRect = typeBox.parentElement.getBoundingClientRect();
      typeBox.style.left = (rect.left - pRect.left) + "px";
      typeBox.style.top = (rect.top - pRect.top) + "px";
      typeBox.style.width = Math.max(1, rect.width) + "px";
      typeBox.style.height = Math.max(1, rect.height) + "px";
    }

    function keepKb(shouldFocus) {
      if (shouldFocus === undefined) shouldFocus = true;
      state.kbHold = true;
      if (!typeBox) return;
      if (state.screen !== "play") {
        typeBox.blur();
        return;
      }
      var i = state.cardN;
      var s = Math.min(4, state.carets[i] || 0);
      pinInputToSlot(i, s);
      if (!shouldFocus) return;
      var sx = window.scrollX || 0;
      var sy = window.scrollY || 0;
      try {
        typeBox.focus({ preventScroll: true });
      } catch (_) {
        typeBox.focus();
      }
      typeBox.value = " ";
      try {
        typeBox.setSelectionRange(1, 1);
      } catch (_) {}
      window.scrollTo(sx, sy);
    }

    function releaseKb() {
      state.kbHold = false;
      if (typeBox) typeBox.blur();
    }

    function flashKeycap(letter) {
      var k = String(letter || "").toLowerCase();
      var btn = root.querySelector('[data-cj-key="' + k + '"]');
      if (!btn) return;
      btn.classList.add("is-pressed");
      setTimeout(function () {
        btn.classList.remove("is-pressed");
      }, 160);
    }

    function acceptRow(i) {
      state.done[i] = true;
      var allDone = state.done.every(function (x) { return x; });
      if (allDone) {
        state.screen = "over";
      } else {
        var n = Math.max(1, state.lesson.length);
        for (var k = 1; k <= n; k++) {
          var cand = (i + k) % n;
          if (!state.done[cand]) {
            state.cardN = cand;
            break;
          }
        }
      }
    }

    function checkAnswer(i) {
      if (state.screen !== "play") return;
      if (state.done[i]) return;
      state.cardN = i;
      var card = state.lesson[i];
      if (!card) return;
      var buf = slotsCode(state.buffers[i] || []);
      var ok = buf === card.c;
      state.flash[i] = ok ? "ok" : "bad";
      if (ok) {
        acceptRow(i);
      } else {
        state.carets[i] = 0;
      }
      saveSession();
      renderAll();
      setTimeout(function () {
        state.flash[i] = null;
        renderRowState(i);
      }, 480);
    }

    function toggleHint(i) {
      if (state.screen !== "play" || state.done[i]) return;
      state.cardN = i;
      state.hintOn[i] = !state.hintOn[i];
      saveSession();
      renderRowState(i);
      renderStudyPlate();
    }

    function focusRow(i, slotOpt) {
      if (state.screen !== "play") return;
      state.cardN = i;
      if (!state.done[i] && typeof slotOpt === "number") {
        state.carets[i] = Math.min(4, Math.max(0, slotOpt));
      }
      saveSession();
      renderActiveStates();
      renderStudyPlate();
    }

    function pushChar(ch) {
      if (state.screen !== "play") return;
      var i = state.cardN;
      if (state.done[i]) return;
      var lower = ch.toLowerCase();
      if (!/^[a-z]$/.test(lower)) return;
      flashKeycap(lower);
      var caret = Math.min(4, state.carets[i] || 0);
      state.buffers[i][caret] = lower;
      if (caret < 4) {
        state.carets[i] = caret + 1;
      }
      saveSession();
      renderRowState(i);
      renderStudyPlate();
    }

    function eraseChar() {
      if (state.screen !== "play") return;
      var i = state.cardN;
      if (state.done[i]) return;
      var caret = state.carets[i] || 0;
      var row = state.buffers[i];
      if (row[caret]) {
        row[caret] = "";
      } else if (caret > 0) {
        row[caret - 1] = "";
        state.carets[i] = caret - 1;
      }
      saveSession();
      renderRowState(i);
      renderStudyPlate();
    }

    function clearRow(i) {
      if (state.screen !== "play" || state.done[i]) return;
      state.buffers[i] = ["", "", "", "", ""];
      state.carets[i] = 0;
      saveSession();
      renderRowState(i);
    }

    function revealUnsolved() {
      if (!state.lesson.length) return;
      for (var i = 0; i < state.lesson.length; i++) {
        state.hintOn[i] = true;
      }
      saveSession();
      renderAll();
    }

    function buildDecompositionHtml(code) {
      var parts = [];
      for (var i = 0; i < code.length; i++) {
        var k = code.charAt(i);
        var grp = KEY_GROUPS[k] || "phil";
        parts.push(
          '<span class="cj-decomp-chip" data-group="' + grp + '">' +
            '<span class="cj-decomp-rad">' + radicalFor(k) + '</span>' +
            '<kbd>' + k.toUpperCase() + '</kbd>' +
          '</span>'
        );
      }
      return parts.join("");
    }

    function renderStudyPlate() {
      if (!studyGlyphEl || !state.lesson.length) return;
      var idx = Math.min(state.lesson.length - 1, Math.max(0, state.cardN));
      var g = state.lesson[idx];
      var num = state.listOffset + idx + 1;
      var cp = g.h.codePointAt(0).toString(16).toUpperCase().padStart(4, "0");
      studyGlyphEl.textContent = g.h;
      if (studyMetaEl) {
        var tier = g.f === 1 ? "Everyday" : "5-Key Extended";
        studyMetaEl.innerHTML =
          '<span>#' + num + '</span>' +
          '<span>U+' + cp + '</span>' +
          '<span>' + tier + '</span>' +
          '<span>Stake ' + g.stake + '</span>';
      }
      if (studyCodeEl) {
        var revealed = state.screen === "over" || state.done[idx] || state.hintOn[idx];
        if (revealed) {
          studyCodeEl.innerHTML =
            '<div class="cj-decomp-list">' + buildDecompositionHtml(g.c) + '</div>';
        } else {
          var typed = (state.buffers[idx] || []).filter(Boolean).length;
          studyCodeEl.innerHTML =
            '<p class="cj-study-prompt">' +
              (typed > 0
                ? 'Press <strong>Space</strong> or <strong>Enter</strong> to check, or click <strong>Hint</strong>.'
                : 'Type 1–5 Cangjie keys (A–Z), click keycaps below, or toggle <strong>Hint</strong>.') +
            '</p>';
        }
      }
    }

    function slotDisplayAt(i, s) {
      var g = state.lesson[i];
      if (!g) return "";
      if (state.screen === "over" || state.done[i]) {
        return g.c.charAt(s) || "";
      }
      return (state.buffers[i] && state.buffers[i][s]) || "";
    }

    function renderRowState(i) {
      var li = listEl.querySelector('[data-cj-row="' + i + '"]');
      if (!li) return;
      var g = state.lesson[i];
      var over = state.screen === "over";
      var finished = !!state.done[i];
      var current = !over && !finished && state.cardN === i;
      var mark = state.flash[i];

      li.className = "cj-work-row" +
        (current ? " is-active" : "") +
        (finished ? " is-done" : "") +
        (mark === "bad" ? " row-bad" : "");

      for (var s = 0; s < 5; s++) {
        var slotEl = li.querySelector('[data-cj-slot="' + i + '-' + s + '"]');
        if (!slotEl) continue;
        var ch = slotDisplayAt(i, s);
        var isCaret = current && (state.carets[i] || 0) === s;
        var cls = "cj-slot";
        if (mark === "ok" || finished) {
          cls += ch ? " is-ok" : " is-ok-empty";
        } else if (mark === "bad") {
          cls += " is-bad";
        } else if (isCaret) {
          cls += " is-caret";
        } else if (ch) {
          cls += " has-char";
        }
        slotEl.className = cls;
        if (ch) {
          slotEl.innerHTML =
            '<span class="cj-slot-rad">' + escapeHtml(radicalFor(ch)) + '</span>' +
            '<span class="cj-slot-lat">' + escapeHtml(ch.toUpperCase()) + '</span>';
        } else {
          slotEl.innerHTML = "";
        }
      }

      var checkBtn = li.querySelector('[data-cj-act="check"]');
      var hintBtn = li.querySelector('[data-cj-act="hint"]');
      var statusEl = li.querySelector('[data-cj-status]');
      var hintLineEl = li.querySelector('[data-cj-hint-line]');

      var hideBtns = over || finished;
      if (checkBtn) checkBtn.style.display = hideBtns ? "none" : "";
      if (hintBtn) {
        hintBtn.style.display = hideBtns ? "none" : "";
        hintBtn.classList.toggle("is-on", !!state.hintOn[i]);
      }

      if (statusEl) {
        if (mark === "ok" || finished) {
          statusEl.className = "cj-status is-ok";
          statusEl.textContent = "✓ 通";
        } else if (mark === "bad") {
          statusEl.className = "cj-status is-bad";
          statusEl.textContent = "✕ Retry";
        } else {
          statusEl.className = "cj-status is-hidden";
          statusEl.textContent = "";
        }
      }

      if (hintLineEl) {
        var showCode = over || finished || state.hintOn[i];
        if (showCode) {
          var radSeq = g.c.split("").map(function (c) { return radicalFor(c); }).join(" ");
          hintLineEl.innerHTML =
            '<span class="cj-ans-rads">' + escapeHtml(radSeq) + '</span>' +
            '<span class="cj-ans-keys">' + escapeHtml(g.c.toUpperCase()) + '</span>';
          hintLineEl.classList.remove("is-empty");
        } else {
          hintLineEl.innerHTML = "";
          hintLineEl.classList.add("is-empty");
        }
      }
    }

    function renderActiveStates() {
      for (var i = 0; i < state.lesson.length; i++) {
        renderRowState(i);
      }
      var solvedCount = state.done.filter(Boolean).length;
      var totalCount = state.lesson.length || SESSION_N;
      if (solvedPillEl) solvedPillEl.innerHTML = "<strong>" + solvedCount + " / " + totalCount + "</strong> Solved";
      if (roundPillEl) roundPillEl.innerHTML = "Round <strong>" + (state.extraRound + 1) + "</strong>";
      if (progressFillEl) {
        progressFillEl.style.width = Math.round((solvedCount / totalCount) * 100) + "%";
      }
      if (bannerEl) {
        bannerEl.hidden = state.screen !== "over";
      }
      if (pauseOverlay) {
        pauseOverlay.hidden = state.screen !== "pause";
      }
    }

    function renderAll() {
      if (dateLabelEl) {
        dateLabelEl.textContent = state.dayKey + (state.dayKey === todayKey ? " · Today" : "");
      }
      if (todayBtn) {
        todayBtn.disabled = state.dayKey === todayKey;
      }
      if (nextDayBtn) {
        nextDayBtn.disabled = state.dayKey >= todayKey;
      }
      if (rangeLabelEl) {
        var a = state.listOffset + 1;
        var b = state.listOffset + state.lesson.length;
        rangeLabelEl.textContent = "Characters " + a + "–" + b;
      }

      listEl.setAttribute("start", String(state.listOffset + 1));
      var html = "";
      for (var i = 0; i < state.lesson.length; i++) {
        var g = state.lesson[i];
        var num = String(state.listOffset + i + 1).padStart(2, "0");
        html +=
          '<li class="cj-work-row" data-cj-row="' + i + '">' +
            '<span class="cj-row-num">' + num + '</span>' +
            '<span class="cj-han-cell">' +
              '<span class="cj-han" data-cj-han="' + i + '" title="Click to select character">' + escapeHtml(g.h) + '</span>' +
            '</span>' +
            '<div class="cj-boxes">';
        for (var s = 0; s < 5; s++) {
          html += '<div class="cj-slot" data-cj-slot="' + i + '-' + s + '"></div>';
        }
        html +=
            '</div>' +
            '<div class="cj-acts">' +
              '<button type="button" class="cj-btn-check" data-cj-act="check" data-row="' + i + '">Check</button>' +
              '<button type="button" class="cj-btn-hint" data-cj-act="hint" data-row="' + i + '">Hint</button>' +
              '<span class="cj-status is-hidden" data-cj-status></span>' +
              '<span class="cj-hint-line is-empty" data-cj-hint-line></span>' +
            '</div>' +
          '</li>';
      }
      listEl.innerHTML = html;
      renderActiveStates();
      renderStudyPlate();
    }

    // Event delegation on worksheet list
    listEl.addEventListener("pointerdown", function (ev) {
      var hanEl = ev.target.closest("[data-cj-han]");
      if (hanEl) {
        ev.stopPropagation();
        releaseKb();
        return;
      }
      var btn = ev.target.closest("button");
      if (btn) {
        ev.preventDefault();
      }
    });

    listEl.addEventListener("click", function (ev) {
      var hanEl = ev.target.closest("[data-cj-han]");
      if (hanEl) {
        ev.stopPropagation();
        var hIdx = Number(hanEl.getAttribute("data-cj-han"));
        state.cardN = hIdx;
        renderActiveStates();
        renderStudyPlate();
        selectLinear(hanEl);
        return;
      }
      var actBtn = ev.target.closest("[data-cj-act]");
      if (actBtn) {
        ev.stopPropagation();
        var rIdx = Number(actBtn.getAttribute("data-row"));
        var act = actBtn.getAttribute("data-cj-act");
        if (act === "check") checkAnswer(rIdx);
        else if (act === "hint") toggleHint(rIdx);
        keepKb(true);
        return;
      }
      var slotEl = ev.target.closest("[data-cj-slot]");
      if (slotEl) {
        ev.stopPropagation();
        var pair = slotEl.getAttribute("data-cj-slot").split("-");
        focusRow(Number(pair[0]), Number(pair[1]));
        keepKb(true);
        return;
      }
      var rowEl = ev.target.closest("[data-cj-row]");
      if (rowEl) {
        focusRow(Number(rowEl.getAttribute("data-cj-row")), null);
        keepKb(true);
      }
    });

    // Interactive QWERTY Radical Keymap
    var keymapEl = root.querySelector("#cj-keymap");
    if (keymapEl) {
      keymapEl.addEventListener("pointerdown", function (ev) {
        if (ev.target.closest("button")) ev.preventDefault();
      });
      keymapEl.addEventListener("click", function (ev) {
        var keyBtn = ev.target.closest("[data-cj-key]");
        if (keyBtn) {
          var k = keyBtn.getAttribute("data-cj-key");
          if (k === "backspace") eraseChar();
          else if (k === "enter") checkAnswer(state.cardN);
          else pushChar(k);
          keepKb(true);
        }
      });
      keymapEl.addEventListener("mouseover", function (ev) {
        var keyBtn = ev.target.closest("[data-cj-key]");
        if (!keyBtn || !keyHoverEl) return;
        var k = keyBtn.getAttribute("data-cj-key");
        if (!RADICALS[k]) return;
        var grp = GROUP_NAMES[KEY_GROUPS[k]] || "";
        keyHoverEl.innerHTML =
          '<strong>' + k.toUpperCase() + ' · ' + RADICALS[k] + '</strong> — ' +
          escapeHtml(AUX_HINTS[k] || "") +
          ' <span class="cj-key-meta-tag">' + grp + ' · Stake ' + WEIGHTS[k] + '</span>';
      });
    }

    function handleKey(ev, fromBox) {
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      var key = ev.key;
      var special = key === "Backspace" || key === " " || key === "Enter" ||
        key === "Escape" || key === "ArrowLeft" || key === "ArrowRight" ||
        key === "ArrowUp" || key === "ArrowDown" || key === "?";

      if (special || (!fromBox && key.length === 1 && /^[a-zA-Z]$/.test(key))) {
        ev.preventDefault();
      }

      if (state.screen === "over") {
        if (key === "Enter") moreTen();
        return;
      }
      if (state.screen === "pause") {
        if (key === "Escape") {
          state.screen = "play";
          renderActiveStates();
          keepKb(true);
        }
        return;
      }

      if (key === "Escape") {
        state.screen = "pause";
        renderActiveStates();
        keepKb(false);
      } else if (key === "Enter" || key === " ") {
        checkAnswer(state.cardN);
        setTimeout(function () { keepKb(true); }, 10);
      } else if (key === "?") {
        toggleHint(state.cardN);
      } else if (key === "ArrowLeft") {
        var i = state.cardN;
        state.carets[i] = Math.max(0, (state.carets[i] || 0) - 1);
        renderRowState(i);
        pinInputToSlot(i, state.carets[i]);
      } else if (key === "ArrowRight") {
        var i2 = state.cardN;
        state.carets[i2] = Math.min(4, (state.carets[i2] || 0) + 1);
        renderRowState(i2);
        pinInputToSlot(i2, state.carets[i2]);
      } else if (key === "ArrowUp") {
        var prev = (state.cardN + state.lesson.length - 1) % state.lesson.length;
        focusRow(prev, null);
        pinInputToSlot(prev, state.carets[prev] || 0);
      } else if (key === "ArrowDown") {
        var nxt = (state.cardN + 1) % state.lesson.length;
        focusRow(nxt, null);
        pinInputToSlot(nxt, state.carets[nxt] || 0);
      } else if (key === "Backspace") {
        eraseChar();
        pinInputToSlot(state.cardN, state.carets[state.cardN] || 0);
      } else if (key === "Delete") {
        clearRow(state.cardN);
      } else if (!fromBox && key.length === 1 && /^[a-zA-Z]$/.test(key)) {
        pushChar(key);
        pinInputToSlot(state.cardN, state.carets[state.cardN] || 0);
      }
    }

    if (typeBox) {
      typeBox.addEventListener("keydown", function (ev) {
        handleKey(ev, true);
      });
      typeBox.addEventListener("input", function () {
        var v = typeBox.value;
        if (v === "") {
          eraseChar();
        } else {
          for (var idx = 0; idx < v.length; idx++) {
            var ch = v.charAt(idx);
            if (/^[a-zA-Z]$/.test(ch)) pushChar(ch);
          }
        }
        typeBox.value = " ";
        try { typeBox.setSelectionRange(1, 1); } catch (_) {}
        pinInputToSlot(state.cardN, state.carets[state.cardN] || 0);
      });
      typeBox.addEventListener("blur", function () {
        if (state.screen === "play" && state.kbHold) {
          setTimeout(function () {
            if (document.activeElement && document.activeElement.tagName === "INPUT" && document.activeElement !== typeBox) {
              return;
            }
          }, 0);
        }
      });
    }

    window.addEventListener("keydown", function (ev) {
      var t = ev.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) {
        return;
      }
      handleKey(ev, false);
    });

    if (moreBtn) {
      moreBtn.addEventListener("pointerdown", function (ev) { ev.preventDefault(); });
      moreBtn.addEventListener("click", function () { moreTen(); });
    }
    if (bannerMoreBtn) {
      bannerMoreBtn.addEventListener("click", function () { moreTen(); });
    }
    if (revealBtn) {
      revealBtn.addEventListener("click", function () { revealUnsolved(); });
    }
    if (resetBtn) {
      resetBtn.addEventListener("click", function () {
        try { sessionStorage.removeItem(storageKey(state.dayKey)); } catch (_) {}
        startDay(state.dayKey, true);
      });
    }
    if (resumeBtn) {
      resumeBtn.addEventListener("click", function () {
        state.screen = "play";
        renderActiveStates();
        keepKb(true);
      });
    }
    if (prevDayBtn) {
      prevDayBtn.addEventListener("click", function () {
        startDay(shiftDayKey(state.dayKey, -1), false);
      });
    }
    if (todayBtn) {
      todayBtn.addEventListener("click", function () {
        startDay(todayKey, false);
      });
    }
    if (nextDayBtn) {
      nextDayBtn.addEventListener("click", function () {
        if (state.dayKey < todayKey) {
          startDay(shiftDayKey(state.dayKey, 1), false);
        }
      });
    }

    startDay(todayKey, false);
    // Position hidden input without hijacking scroll on initial page paint
    requestAnimationFrame(function () {
      pinInputToSlot(state.cardN, state.carets[state.cardN] || 0);
    });
  }

  // =========================================================================
  // 2. DICTIONARY LOOKUP APP (#cj-dict-app)
  // =========================================================================
  function initDictionaryApp(root) {
    var inputEl = root.querySelector("#cj-dict-input");
    var clearBtn = root.querySelector("#cj-dict-clear");
    var countEl = root.querySelector("#cj-dict-count");
    var resultsEl = root.querySelector("#cj-dict-results");
    var filterStrip = root.querySelector("#cj-dict-radicals");

    var allChars = null;
    var byHan = new Map();

    function radPillsHtml(code) {
      var out = "";
      for (var i = 0; i < code.length; i++) {
        var k = code.charAt(i);
        var grp = KEY_GROUPS[k] || "phil";
        out +=
          '<span class="cj-decomp-chip" data-group="' + grp + '">' +
            '<span class="cj-decomp-rad">' + radicalFor(k) + '</span>' +
            '<kbd>' + k.toUpperCase() + '</kbd>' +
          '</span>';
      }
      return out;
    }

    function renderEntries(items, note) {
      if (countEl) countEl.textContent = note;
      if (!items.length) {
        resultsEl.innerHTML =
          '<p class="cj-dict-empty">No matching entries in Rime <code>cangjie5.base</code>. Try typing a Traditional Chinese character (e.g. <strong>倉頡日課</strong>) or a Cangjie 5 code prefix (e.g. <strong>oiar</strong>, <strong>ab</strong>, <strong>vmf</strong>).</p>';
        return;
      }
      var html = "";
      for (var i = 0; i < items.length; i++) {
        var g = items[i];
        var cp = g.h.codePointAt(0).toString(16).toUpperCase().padStart(4, "0");
        var st = stakeOf(g.c, g.f);
        html +=
          '<div class="cj-dict-card">' +
            '<div class="cj-dict-glyph-box">' +
              '<span class="cj-dict-glyph">' + escapeHtml(g.h) + '</span>' +
              '<span class="cj-dict-cp">U+' + cp + '</span>' +
            '</div>' +
            '<div class="cj-dict-body">' +
              '<div class="cj-dict-top">' +
                '<code class="cj-dict-code">' + escapeHtml(g.c.toUpperCase()) + '</code>' +
                '<span class="cj-dict-badge">' + g.n + (g.n === 1 ? " key" : " keys") + (g.f === 1 ? " · Common" : "") + ' · Stake ' + st + '</span>' +
              '</div>' +
              '<div class="cj-decomp-list">' + radPillsHtml(g.c) + '</div>' +
            '</div>' +
          '</div>';
      }
      resultsEl.innerHTML = html;
    }

    function runQuery() {
      if (!allChars) return;
      var q = (inputEl.value || "").trim();
      if (!q) {
        var featured = ["倉", "頡", "日", "課", "書", "經", "明", "學", "風", "龍", "龜", "鬱"]
          .map(function (ch) { return byHan.get(ch); })
          .filter(Boolean);
        renderEntries(featured, "Showing 12 sample characters · 20,910 entries indexed");
        return;
      }

      // Check if ASCII code query vs Radical sequence vs Hanzi characters
      if (/^[a-zA-Z]+$/.test(q)) {
        var codeQ = q.toLowerCase();
        var exact = [];
        var prefix = [];
        for (var i = 0; i < allChars.length; i++) {
          var g = allChars[i];
          if (g.c === codeQ) exact.push(g);
          else if (g.c.indexOf(codeQ) === 0) prefix.push(g);
        }
        prefix.sort(function (a, b) {
          if (b.f !== a.f) return b.f - a.f;
          if (a.n !== b.n) return a.n - b.n;
          return a.c < b.c ? -1 : 1;
        });
        var combined = exact.concat(prefix);
        var shown = combined.slice(0, 96);
        renderEntries(
          shown,
          combined.length + ' match' + (combined.length === 1 ? '' : 'es') + ' for code prefix “' + codeQ.toUpperCase() + '”' +
          (combined.length > 96 ? ' (showing top 96)' : '')
        );
        return;
      }

      // Check if user pasted Chinese characters — decompose each unique/ordered character
      var chars = Array.from(q);
      var matched = [];
      var seen = new Set();
      for (var cIdx = 0; cIdx < chars.length; cIdx++) {
        var ch = chars[cIdx];
        if (/\s/.test(ch) || seen.has(ch)) continue;
        seen.add(ch);
        var entry = byHan.get(ch);
        if (entry) matched.push(entry);
      }
      renderEntries(
        matched,
        matched.length + ' character' + (matched.length === 1 ? '' : 's') + ' decomposed from input'
      );
    }

    fetch("/cangjie/cangjie.json")
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (table) {
        allChars = table.chars || [];
        for (var i = 0; i < allChars.length; i++) {
          byHan.set(allChars[i].h, allChars[i]);
        }
        runQuery();
      })
      .catch(function (err) {
        if (resultsEl) {
          resultsEl.innerHTML = '<p class="cj-dict-empty">Could not load dictionary: ' + escapeHtml(err.message) + '</p>';
        }
      });

    if (inputEl) {
      inputEl.addEventListener("input", runQuery);
    }
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        inputEl.value = "";
        inputEl.focus();
        runQuery();
      });
    }
    if (filterStrip) {
      filterStrip.addEventListener("click", function (ev) {
        var btn = ev.target.closest("[data-rad-code]");
        if (!btn || !inputEl) return;
        var k = btn.getAttribute("data-rad-code");
        if (!/^[a-zA-Z]*$/.test(inputEl.value.trim())) {
          inputEl.value = k;
        } else if (inputEl.value.trim().length < 5) {
          inputEl.value = inputEl.value.trim() + k;
        }
        inputEl.focus();
        runQuery();
      });
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    var practiceRoot = document.getElementById("cj-app");
    if (practiceRoot) initPracticeApp(practiceRoot);

    var dictRoot = document.getElementById("cj-dict-app");
    if (dictRoot) initDictionaryApp(dictRoot);
  });
})();
