// Run with: node --test app/src/test/js/player.test.js   (from IntoMoviesAndroid/)
const test = require('node:test');
const assert = require('node:assert');
const {
  shouldFixCinesrcLift,
  isInteractiveTarget,
  shouldRelayOuter,
  isPlayerMedia,
  childFrame,
  isSkipIntroLabel,
  isNextEpisodeLabel,
  isPromptButtonLabel,
  tvOsdStep,
  TV_OSD_BUTTONS,
  preferredTrackMode,
  activeTrackIndex,
  trackFocus,
  reconcileTrackFocus,
  resetCinesrcSubPrefs,
  containsDeep
} = require('../../main/assets/player.js');

test('shouldFixCinesrcLift always applies on Android TV even when customized', () => {
  assert.strictEqual(shouldFixCinesrcLift('cinesrc.st', true, 960, 540, false), true);
  assert.strictEqual(shouldFixCinesrcLift('sub.cinesrc.st', true, 960, 540, false), true);
  assert.strictEqual(shouldFixCinesrcLift('cinesrc.st', true, 960, 540, true), true);
});

test('shouldFixCinesrcLift skips phone landscape/customized tablets and applies on uncustomized tablets', () => {
  assert.strictEqual(shouldFixCinesrcLift('cinesrc.st', false, 800, 360, false), false);
  assert.strictEqual(shouldFixCinesrcLift('cinesrc.st', false, 1024, 768, false), true);
  assert.strictEqual(shouldFixCinesrcLift('cinesrc.st', false, 1024, 768, true), false);
  assert.strictEqual(shouldFixCinesrcLift('embedwave.cc', true, 960, 540, false), false);
});

test('isInteractiveTarget detects controls and ignores plain video/overlay', () => {
  const mk = (match) => ({ closest: (sel) => (match && sel.includes(match) ? {} : null) });
  assert.strictEqual(isInteractiveTarget(mk('button')), true);
  assert.strictEqual(isInteractiveTarget(mk('.notflix-custom-time-range')), true);
  assert.strictEqual(isInteractiveTarget(mk('.emb-bar')), true);
  assert.strictEqual(isInteractiveTarget({ parentElement: mk('[role="slider"]') }), true);
  assert.strictEqual(isInteractiveTarget(mk(null)), false);
  assert.strictEqual(isInteractiveTarget(null), false);
});

test('shouldRelayOuter marks child frames as fullscreen for any fullscreen element (section or iframe)', () => {
  assert.strictEqual(shouldRelayOuter(false, null), false);
  assert.strictEqual(shouldRelayOuter(true, null), true);
  assert.strictEqual(shouldRelayOuter(false, { tagName: 'SECTION' }), true);
  assert.strictEqual(shouldRelayOuter(false, { tagName: 'IFRAME' }), true);
});

test('only visible media in the fullscreen player receives TV controls', () => {
  const section = {};
  const frame = {parentNode:{host:section}, checkVisibility:() => true};
  const preview = {parentNode:section, checkVisibility:options => !options.checkOpacity};
  assert.equal(isPlayerMedia(frame, section), true);
  assert.equal(isPlayerMedia(frame, frame), true);
  assert.equal(isPlayerMedia(frame, null), true);
  assert.equal(isPlayerMedia(frame, {}), false);
  assert.equal(isPlayerMedia(preview, section), false);
  assert.equal(isPlayerMedia(preview, null), false);
});

test('hidden player controls cannot hold Back after a server switch', () => {
  const fs = {};
  const frames = [true,false].map(visible => ({
    tagName:'IFRAME', parentNode:fs, contentWindow:{}, visible,
    checkVisibility() { return this.visible; }
  }));
  const [a,b] = frames;
  const owner = source => childFrame(source, frames, true, fs);
  assert.equal(owner(a.contentWindow), a);
  a.visible = false;
  b.visible = true;
  assert.equal(owner(a.contentWindow), null);
  assert.equal(owner(b.contentWindow), b);
  assert.equal(childFrame(a.contentWindow, frames, false, fs), a);
  assert.equal(childFrame(b.contentWindow, frames, true, {}), null);
});

test('TV arrows skip unavailable captions in both directions but keep provider menus reachable', () => {
  const skip = { visible: true, row: 'buttons', index: 2, ccOpen: false };
  const speed = tvOsdStep(skip, 'right', 0).state;
  assert.equal(speed.index, 4);
  assert.equal(tvOsdStep(speed, 'left', 0).state.index, 2);
  assert.equal(tvOsdStep(skip, 'right', 0, false, true).state.index, 3);
});

test('TV OK toggles on first press while arrows preview controls without acting', () => {
  const hidden = { visible: false, row: 'buttons', index: 1, ccOpen: false, ccIndex: 0 };
  for (const key of [
    'ok', 'left', 'right', 'up', 'down', 'wake'
  ]) {
    const res = tvOsdStep(hidden, key, 2);
    assert.strictEqual(res.state.visible, true, `key ${key} should show OSD`);
    assert.strictEqual(res.state.row, 'buttons', `key ${key} should highlight button bar`);
    const target = key === 'left' ? 'back15' : key === 'right' ? 'fwd15' : 'play';
    assert.strictEqual(TV_OSD_BUTTONS[res.state.index], target);
    assert.strictEqual(tvOsdStep(res.state, 'ok', 2).action, target === 'play' ? 'toggle' : target);
    assert.strictEqual(res.action, key === 'ok' ? 'toggle' : null);
  }

  const secondOk = tvOsdStep(tvOsdStep(hidden, 'ok', 2).state, 'ok', 2);
  assert.strictEqual(secondOk.action, 'toggle');
});

test('tvOsdStep executes commands once OSD is visible: scrub, CC menu, media keys, and exit_fs', () => {
  const hidden = { visible: false, row: 'buttons', index: 1, ccOpen: false, ccIndex: 0 };
  let s = tvOsdStep(hidden, 'right', 2).state; // wakes OSD first without seeking
  assert.strictEqual(s.visible, true);
  assert.strictEqual(TV_OSD_BUTTONS[s.index], 'fwd15');

  // Move up to scrubber and seek +15s while OSD is open
  s = tvOsdStep(s, 'up', 2).state;
  assert.strictEqual(s.row, 'scrub');
  const seekR = tvOsdStep(s, 'right', 2);
  assert.strictEqual(seekR.action, 'fwd15');

  // Back down to buttons -> step right to CC -> pick track
  s = tvOsdStep(seekR.state, 'down', 2).state;
  assert.strictEqual(TV_OSD_BUTTONS[s.index], 'play');

  const mediaFwd = tvOsdStep(s, 'media_fwd', 2);
  assert.strictEqual(mediaFwd.action, 'fwd15');

  s = tvOsdStep(s, 'right', 2).state; // fwd15
  s = tvOsdStep(s, 'right', 2).state; // cc
  assert.strictEqual(TV_OSD_BUTTONS[s.index], 'cc');

  const openCc = tvOsdStep(s, 'ok', 2);
  assert.strictEqual(openCc.state.ccOpen, true);
  assert.strictEqual(openCc.action, null);

  const moveCc = tvOsdStep(openCc.state, 'down', 2);
  assert.strictEqual(moveCc.state.ccIndex, 1);

  const pickCc = tvOsdStep(moveCc.state, 'ok', 2);
  assert.strictEqual(pickCc.state.ccOpen, false);
  assert.strictEqual(pickCc.state.visible, false);
  assert.strictEqual(pickCc.action, 'cc_pick');

  s = tvOsdStep(pickCc.state, 'ok', 2).state; // wake again
  assert.strictEqual(TV_OSD_BUTTONS[s.index], 'play');
  s = tvOsdStep(s, 'right', 2).state;
  s = tvOsdStep(s, 'right', 2).state;
  s = tvOsdStep(s, 'right', 2).state; // speed
  s = tvOsdStep(s, 'right', 2).state; // exit_fs
  assert.strictEqual(TV_OSD_BUTTONS[s.index], 'exit_fs');
  const exitRes = tvOsdStep(s, 'ok', 2);
  assert.strictEqual(exitRes.action, 'exit_fs');
  assert.strictEqual(exitRes.state.visible, false);

  // Moving down from buttons hides OSD
  const hide = tvOsdStep(s, 'down', 2);
  assert.strictEqual(hide.state.visible, false);
});

test('confirming Off, the current track or a new language returns directly to video', () => {
  for (const ccIndex of [0, 1, 2]) {
    const menu = { visible: true, row: 'buttons', index: 3, ccOpen: true, ccIndex };
    const result = tvOsdStep(menu, 'ok', 2);
    assert.strictEqual(result.action, 'cc_pick');
    assert.strictEqual(result.state.ccIndex, ccIndex);
    assert.ok(!result.state.visible && !result.state.ccOpen);
    assert.strictEqual(tvOsdStep(result.state, 'up', 2).action, null);
    assert.strictEqual(tvOsdStep(result.state, 'ok', 2).action, 'toggle');
  }
});

test('isPromptButtonLabel detects Skip Intro and Next Episode prompts and ignores others', () => {
  assert.strictEqual(isSkipIntroLabel('Skip Intro'), true);
  assert.strictEqual(isSkipIntroLabel('Skip intro'), true);
  assert.strictEqual(isSkipIntroLabel('Skip Opening'), true);
  assert.strictEqual(isSkipIntroLabel('Skip Outro'), true);
  assert.strictEqual(isSkipIntroLabel('Skip Credits'), true);
  assert.strictEqual(isSkipIntroLabel('Skip Intro (5s)'), true);
  assert.strictEqual(isSkipIntroLabel('⏩ Skip Intro ▸'), true);
  assert.strictEqual(isSkipIntroLabel('Skip 15s'), false);
  assert.strictEqual(isSkipIntroLabel('Next Episode'), false);

  assert.strictEqual(isNextEpisodeLabel('Next Episode'), true);
  assert.strictEqual(isNextEpisodeLabel('▶ Next Episode'), true);
  assert.strictEqual(isNextEpisodeLabel('Next Episode (5)'), true);
  assert.strictEqual(isNextEpisodeLabel('Play Next Episode'), true);
  assert.strictEqual(isNextEpisodeLabel('Next Episode\n5s'), true);
  assert.strictEqual(isNextEpisodeLabel('Next Ep.'), true);
  assert.strictEqual(isNextEpisodeLabel('Play Next'), true);
  assert.strictEqual(isNextEpisodeLabel('Watch Next'), true);
  assert.strictEqual(isNextEpisodeLabel('Up Next: S1 E2'), true);
  assert.strictEqual(isNextEpisodeLabel('Next Page'), false);
  assert.strictEqual(isNextEpisodeLabel('Next'), false);
  assert.strictEqual(isNextEpisodeLabel('Play'), false);

  assert.strictEqual(isPromptButtonLabel('Skip Intro'), true);
  assert.strictEqual(isPromptButtonLabel('Next Episode'), true);
  assert.strictEqual(isPromptButtonLabel('Play'), false);
});

test('tvOsdStep activates highlighted prompt on OK when OSD is hidden, while arrows still wake OSD', () => {
  const hidden = { visible: false, row: 'buttons', index: 1, ccOpen: false, ccIndex: 0 };
  const promptHit = tvOsdStep(hidden, 'ok', 2, true);
  assert.strictEqual(promptHit.action, 'activate_prompt');
  assert.strictEqual(promptHit.state.visible, false);

  for (const key of ['left', 'right', 'up', 'down', 'wake']) {
    const wake = tvOsdStep(hidden, key, 2, true);
    assert.strictEqual(wake.action, null);
    assert.strictEqual(wake.state.visible, true);
  }

  const wakeOkAfter = tvOsdStep(hidden, 'down', 2, true);
  const toggle = tvOsdStep(wakeOkAfter.state, 'ok', 2, true);
  assert.strictEqual(toggle.action, 'toggle');
});

test('tvOsdStep back closes CC menu first, then hides OSD, then no-ops', () => {
  const ccOpen = { visible: true, row: 'buttons', index: 3, ccOpen: true, ccIndex: 1 };
  const closeCc = tvOsdStep(ccOpen, 'back', 2);
  assert.strictEqual(closeCc.action, null);
  assert.strictEqual(closeCc.state.ccOpen, false);
  assert.strictEqual(closeCc.state.visible, true);

  const closeOsd = tvOsdStep(closeCc.state, 'back', 2);
  assert.strictEqual(closeOsd.action, null);
  assert.strictEqual(closeOsd.state.visible, false);

  const noop = tvOsdStep(closeOsd.state, 'back', 2);
  assert.strictEqual(noop.action, null);
  assert.strictEqual(noop.state.visible, false);
});

test('preferredTrackMode preserves hidden mode so custom subtitle renderers do not duplicate captions', () => {
  assert.strictEqual(preferredTrackMode([{ mode: 'hidden' }, { mode: 'disabled' }], undefined, true), 'hidden');
  assert.strictEqual(preferredTrackMode([{ mode: 'disabled' }], 'hidden'), 'hidden');
  assert.strictEqual(preferredTrackMode([{ mode: 'showing' }], undefined), 'showing');
  assert.strictEqual(preferredTrackMode([], undefined), 'showing');
});

test('resetCinesrcSubPrefs clears stale non-English selections once and preserves user changes afterward', () => {
  const map = new Map([
    ['cinesrc-subtitle-preference', '{"language":"ar"}'],
    ['cinesrc-subtitle-selection:123:movie:', '{"language":"es","id":"99"}'],
    ['cinesrc_player_settings', JSON.stringify({ preferredQuality: '1080p', preferredSubtitleLanguage: 'Spanish', subtitlesEnabled: true })],
    ['unrelated-key', 'keep']
  ]);
  const storage = {
    get length() { return map.size; },
    key: (i) => Array.from(map.keys())[i] || null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k)
  };

  assert.strictEqual(resetCinesrcSubPrefs(storage), true);
  assert.strictEqual(map.get('im_cinesrc_sub_reset_v1'), '1');
  assert.strictEqual(map.has('cinesrc-subtitle-preference'), false);
  assert.strictEqual(map.has('cinesrc-subtitle-selection:123:movie:'), false);
  assert.strictEqual(map.get('unrelated-key'), 'keep');
  assert.deepStrictEqual(JSON.parse(map.get('cinesrc_player_settings')), {
    preferredQuality: '1080p',
    preferredSubtitleLanguage: 'English',
    subtitlesEnabled: true
  });

  // Subsequent user choices must not be overwritten on future loads.
  map.set('cinesrc-subtitle-preference', '{"language":"fr"}');
  assert.strictEqual(resetCinesrcSubPrefs(storage), false);
  assert.strictEqual(map.get('cinesrc-subtitle-preference'), '{"language":"fr"}');
});

test('isInteractiveTarget checks shadow hosts and composedPath across shadow boundaries', () => {
  const shadowHost = { closest: (sel) => (sel.includes('media-control-bar') ? shadowHost : null) };
  const shadowEl = {
    closest: () => null,
    getRootNode: () => ({ host: shadowHost })
  };
  assert.strictEqual(isInteractiveTarget(shadowEl), true);

  const plainShadowEl = {
    closest: () => null,
    getRootNode: () => ({ host: { closest: () => null } })
  };
  assert.strictEqual(isInteractiveTarget(plainShadowEl), false);

  const composedEvt = {
    composedPath: () => [
      { matches: () => false, closest: () => null },
      { matches: (sel) => sel.includes('media-control-bar'), closest: () => null }
    ]
  };
  assert.strictEqual(isInteractiveTarget(composedEvt), true);
});

test('tvOsdStep clamps stale ccIndex when textTrack count shrinks while CC menu is open', () => {
  const stale = { visible: true, row: 'buttons', index: 3, ccOpen: true, ccIndex: 5 };
  const clamped = tvOsdStep(stale, 'ok', 2, false);
  assert.deepStrictEqual(clamped, {
    state: { visible: false, row: 'buttons', index: 3, ccOpen: false, ccIndex: 2 },
    action: 'cc_pick'
  });

  const empty = tvOsdStep(stale, 'down', 0, false);
  assert.deepStrictEqual(empty, {
    state: { visible: true, row: 'buttons', index: 3, ccOpen: false, ccIndex: 0 },
    action: null
  });
});

test('containsDeep finds descendants across light and nested shadow-root boundaries', () => {
  const fsHost = {};
  const shadow = { parentNode: null, host: fsHost };
  const wrapper = { parentNode: shadow };
  const video = { parentNode: wrapper };
  const outside = { parentNode: { parentNode: null } };

  assert.strictEqual(containsDeep(fsHost, fsHost), true);
  assert.strictEqual(containsDeep(fsHost, video), true);
  assert.strictEqual(containsDeep(fsHost, outside), false);
});

test('dedicated transports act once even when subtitles just closed the controls', () => {
  const menu = {visible:true, row:'buttons', index:3, ccOpen:true, ccIndex:1};
  const hidden = tvOsdStep(menu, 'ok', 2).state;
  const actions = {media_toggle:'toggle', media_play:'play', media_pause:'pause', media_fwd:'fwd15', media_back:'back15'};
  for (const [key, action] of Object.entries(actions)) {
    const result = tvOsdStep(hidden, key, 2, true);
    assert.strictEqual(result.action, action);
    assert.strictEqual(result.state.visible, true);
  }
});

test('the visible native track takes precedence over a hidden track or remembered renderer', () => {
  const mixed = [{mode:'hidden'}, {mode:'showing'}];
  assert.strictEqual(activeTrackIndex(mixed), 2);
  assert.strictEqual(preferredTrackMode(mixed, 'hidden'), 'showing');
  assert.strictEqual(activeTrackIndex([{mode:'disabled'}, {mode:'hidden'}], true), 2);
  assert.strictEqual(activeTrackIndex([{mode:'disabled'}]), 0);
});

test('CC tracks follow their object through insertions and removals and reject a missing choice', () => {
  const a = {label:'English',mode:'showing'}, b = {label:'English'}, c = {label:'French'};
  const focus = trackFocus(b);
  assert.deepStrictEqual(reconcileTrackFocus([b,c], focus), {index:1, lost:false});
  assert.deepStrictEqual(reconcileTrackFocus([a,c,b], focus), {index:3, lost:false});
  assert.deepStrictEqual(reconcileTrackFocus([a,c], focus), {index:1, lost:true});
  assert.deepStrictEqual(reconcileTrackFocus([], focus), {index:0, lost:true});
  assert.deepStrictEqual(reconcileTrackFocus([a,b], null), {index:0, lost:false});
});

test('a native track loaded in the background is not an active subtitle', () => {
  const tracks = [{mode:'hidden'}, {mode:'disabled'}];
  assert.equal(activeTrackIndex(tracks, false), 0);
  assert.equal(preferredTrackMode(tracks, undefined, false), 'showing');
  assert.equal(preferredTrackMode(tracks, undefined, true), 'hidden');
});

test('changing a track language in place invalidates the displayed choice', () => {
  const track = {label:'French', language:'fr', mode:'disabled'};
  const focus = trackFocus(track);
  track.language = 'de';
  assert.deepStrictEqual(reconcileTrackFocus([track], focus), {index:0, lost:true});
  track.language = 'fr';
  track.label = 'English';
  assert.deepStrictEqual(reconcileTrackFocus([track], focus), {index:0, lost:true});
});
