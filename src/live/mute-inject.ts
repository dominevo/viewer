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
