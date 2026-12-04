/**
 * The host → embed mute handoff script (planning#937). Pure.
 *
 * Two layers, both load-bearing (see the mute effect in `LiveViewWebView`): a
 * direct write on the CURRENT <video>, and `__dominevoEmbed.setMuted`, the
 * embed-side owner. The second is a guarded no-op until the page exposes its
 * control surface — the embed announces that moment (`controlsReady`) and the
 * host answers by sending this script again with the CURRENT value.
 */
export function muteInjectScript(muted: boolean): string {
  const m = muted ? 'true' : 'false'
  return (
    `(function(){var v=document.querySelector('video');if(v){v.muted=${m};v.defaultMuted=${m};` +
    `if(!${m}){v.volume=1;try{var p=v.play&&v.play();if(p&&p.catch)p.catch(function(){});}catch(e){}}}` +
    `window.__dominevoEmbed&&window.__dominevoEmbed.setMuted&&window.__dominevoEmbed.setMuted(${m});})(); true;`
  )
}

/**
 * The host's answer to the embed's `controlsReady`: the CURRENT mute, as the
 * native script and as the web postMessage command. One function, so the value
 * the two hosts hand over cannot drift apart.
 */
export function controlsReadyAnswer(muted: boolean): {
  readonly script: string
  readonly command: { readonly kind: 'setMuted'; readonly value: boolean }
} {
  return { script: muteInjectScript(muted), command: { kind: 'setMuted', value: muted } }
}
