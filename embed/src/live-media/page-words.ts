/**
 * page-words: the sentences of a tile on a page that has no app around it to supply them (planning#1368): the live view
 * inside a notification. They are the app's own (`locales/`), said once more, because the page is loaded where memory is
 * short and a whole locale is large; `__tests__/page-words.spec.ts` keeps the two the same. What the app says of its
 * settings is said differently here.
 */
import { liveNoteTexts } from '../../../src/live/live-notes'
import { liveRefusalTexts } from '../../../src/live/live-refusal-text'
import { talkNoteTexts } from '../../../src/live/talk-notes'

type PageLanguage = 'en' | 'it'

/** By the key that the app has for the sentence. */
export const PAGE_TEXTS: Readonly<Record<PageLanguage, Readonly<Record<string, string>>>> = {
  en: {
    'v2.live.error': 'Unable to load the live stream.',
    'v2.live.retry': 'Retry',
    'v2.live.refused.notFound': 'Not available: this camera may have been removed, or you may not have access to it.',
    'v2.live.refused.scope': 'You are not allowed to see this camera.',
    'v2.live.refused.asleep': 'The camera is asleep and did not wake up.',
    'v2.live.refused.codec': 'This device cannot play this video.',
    'v2.live.refused.camera': 'The camera is not sending pictures.',
    'v2.live.refused.busy': 'The hub is busy. Trying again shortly.',
    'v2.live.trouble.noAnswer': 'The hub does not answer. Trying again.',
    'v2.live.trouble.lost': 'Connection lost. Trying again.',
    'v2.live.trouble.noPicture': 'No picture yet. Trying again.',
    'v2.live.trouble.frozen': 'The picture stopped. Trying again.',
    'v2.live.trouble.decoder': 'The picture could not be shown. Trying again.',
    'v2.live.trouble.switchedOff': 'The live protocol is switched off on the hub.',
    'v2.live.notification.over': 'This live view has ended. Open the notification again.',
    'v2.live.notification.noMediaSource': "The Dominevo protocol cannot be played here. Open the camera in the app, or choose WebRTC in the app's settings.",
    'v2.live.notification.address': "The Dominevo protocol does not work at this address. Open the camera in the app, or choose WebRTC in the app's settings.",
    'v2.live.notification.oldHub': "This hub cannot send pictures over the Dominevo protocol yet. Update the hub, or choose WebRTC in the app's settings.",
    'v2.live.note.linkSlow': 'Slow link: smaller picture',
    'v2.live.note.detectionBusy': 'Hub busy: smaller picture',
    'v2.live.note.soundNotOffered': 'No sound: this hub does not send it yet',
    'v2.live.note.soundUnplayable': 'No sound: its format cannot be played here',
    'v2.live.note.soundFailed': 'No sound for now. Trying again.',
    'native.watch.talk.busy': 'Someone else is talking',
    'native.walkie.failed': 'Could not start the talk',
    'v2.cameraDetail.talkFailed': 'Could not start talk-back. Check microphone access.',
    'v2.live.talk.noMicrophone': 'Talking is not possible here: the browser gives the microphone only to a secure page (https).',
    'v2.live.talk.notOffered': 'This hub cannot carry your voice this way yet: update it.',
    'v2.live.talk.camera': 'You cannot talk through this camera, or you may not.',
    'v2.live.talk.live': 'Talking needs the live picture. Try again when it plays.',
    'v2.live.talk.ended': 'Talking has stopped. Press again to go on.',
  },
  it: {
    'v2.live.error': 'Impossibile caricare lo stream live.',
    'v2.live.retry': 'Riprova',
    'v2.live.refused.notFound': 'Non disponibile: questa telecamera potrebbe essere stata rimossa, o potresti non avere accesso.',
    'v2.live.refused.scope': 'Non hai il permesso di vedere questa telecamera.',
    'v2.live.refused.asleep': 'La telecamera dorme e non si è svegliata.',
    'v2.live.refused.codec': 'Video non supportato dal dispositivo.',
    'v2.live.refused.camera': 'La telecamera non sta inviando immagini.',
    'v2.live.refused.busy': "L'hub è occupato. Riprovo tra poco.",
    'v2.live.trouble.noAnswer': "L'hub non risponde. Riprovo.",
    'v2.live.trouble.lost': 'Collegamento perso. Riprovo.',
    'v2.live.trouble.noPicture': "L'immagine non arriva. Riprovo.",
    'v2.live.trouble.frozen': "L'immagine si è fermata. Riprovo.",
    'v2.live.trouble.decoder': "Problema nel mostrare l'immagine. Riprovo.",
    'v2.live.trouble.switchedOff': "Il protocollo live è spento sull'hub.",
    'v2.live.notification.over': 'Questa vista live è terminata. Apri di nuovo la notifica.',
    'v2.live.notification.noMediaSource': "Qui non si può riprodurre il protocollo Dominevo. Apri la telecamera nell'app, oppure scegli WebRTC nelle impostazioni dell'app.",
    'v2.live.notification.address': "Il protocollo Dominevo non funziona a questo indirizzo. Apri la telecamera nell'app, oppure scegli WebRTC nelle impostazioni dell'app.",
    'v2.live.notification.oldHub': "Questo hub non può ancora inviare immagini con il protocollo Dominevo. Aggiorna l'hub, oppure scegli WebRTC nelle impostazioni dell'app.",
    'v2.live.note.linkSlow': 'Rete lenta: immagine ridotta',
    'v2.live.note.detectionBusy': 'Hub occupato: immagine ridotta',
    'v2.live.note.soundNotOffered': 'Nessun audio: questo hub non lo invia ancora',
    'v2.live.note.soundUnplayable': 'Nessun audio: formato non riproducibile qui',
    'v2.live.note.soundFailed': 'Audio assente per ora. Nuovo tentativo.',
    'native.watch.talk.busy': 'Qualcun altro sta parlando',
    'native.walkie.failed': 'Impossibile avviare la conversazione',
    'v2.cameraDetail.talkFailed': "Impossibile avviare la comunicazione. Verifica l'accesso al microfono.",
    'v2.live.talk.noMicrophone': 'Qui non puoi parlare: il browser dà il microfono solo a una pagina sicura (https).',
    'v2.live.talk.notOffered': 'Questo hub non può ancora trasmettere la tua voce in questo modo: aggiornalo.',
    'v2.live.talk.camera': 'Non si può parlare da questa telecamera, o non ne hai il permesso.',
    'v2.live.talk.live': "Per parlare serve l'immagine dal vivo. Riprova quando è in riproduzione.",
    'v2.live.talk.ended': 'La conversazione si è interrotta. Premi di nuovo per continuare.',
  },
}

/** The word of a view whose login has ended. Nothing is tried again. */
export const VIEW_OVER = 'view-over'

/** Where the app sends a person to its settings, or a sentence is of this page alone. */
const OF_THIS_PAGE: Readonly<Record<string, string>> = {
  [VIEW_OVER]: 'v2.live.notification.over',
  // The button under a camera that did not wake.
  retry: 'v2.live.retry',
  'no-media-source': 'v2.live.notification.noMediaSource',
  'insecure-address': 'v2.live.notification.address',
  'old-hub': 'v2.live.notification.oldHub',
}

/** @param language as the browser says it, `it-CH`. A language without sentences here gets the English ones. */
export function pageWords(language: string | undefined): Readonly<Record<string, string>> {
  const texts = PAGE_TEXTS[language?.split('-')[0]?.toLowerCase() === 'it' ? 'it' : 'en']
  const same = (key: string): string => key
  const keys = { ...liveRefusalTexts(same), ...liveNoteTexts(same), ...talkNoteTexts(same), ...OF_THIS_PAGE }
  return Object.fromEntries(
    Object.entries(keys).flatMap(([word, key]) => {
      const text = texts[key]
      return text === undefined ? [] : [[word, text]]
    }),
  )
}
