/**
 * What's new — the notes the operator reads once, at the first launch of a
 * version, and again from Settings → Info.
 *
 * FILL THIS IN BEFORE EVERY SHIP: `release:ota:*` and `release:native:*`
 * run `scripts/lib/check-whats-new.js` first and refuse to bump unless the
 * version they are about to write has an entry here; `whats-new.spec.ts`
 * holds the version in `package.json` to the same rule in CI. Newest first,
 * both languages.
 *
 * ONE LINE PER CHANGE. Name what is fixed or new — never why, never how,
 * never the trade-off, never the incident. If a line needs a subordinate
 * clause it is already too long. Under 90 characters; never over 140.
 *
 * "short lines" was already written here and it was not enough: by
 * 2026-09-22 the notes had drifted to 250–406 characters each, three
 * sentences apiece, arguing the design. The reasoning belongs in the ADR and
 * the commit — the operator reading this on a phone wants to know what
 * changed, not to be convinced. `whats-new.spec.ts` now holds the ceiling.
 */
export interface WhatsNewEntry {
  readonly version: string
  /** ISO date of the ship. */
  readonly date: string
  readonly notes: {
    readonly en: readonly string[]
    readonly it: readonly string[]
  }
}

// i18n-ok: release notes carry their own `en` + `it` text per entry (typed, held by whats-new.spec.ts)
export const WHATS_NEW: readonly WhatsNewEntry[] = [
  {
    version: '0.1.271',
    date: '2027-01-02',
    notes: {
      en: [
        'New home widgets: "Shortcut" opens one app, "My apps" opens four.',
        '"Shortcut" is also on the lock screen, as a circle.',
        'An opened practice reminder is one card, with the next word inside it.',
      ],
      it: [
        'Nuovi widget: "Scorciatoia" apre una app, "Le mie app" ne apre quattro.',
        '"Scorciatoia" c\'è anche sul blocco schermo, come cerchio.',
        'Il promemoria di ripasso aperto è una scheda sola, con la parola successiva dentro.',
      ],
    },
  },
  {
    version: '0.1.270',
    date: '2027-01-02',
    notes: {
      en: [
        'The screen no longer stops answering after closing a page opened over a camera.',
        'Alerts, settings and apps opened over a camera fill the whole screen.',
      ],
      it: [
        'Lo schermo non si blocca più chiudendo una pagina aperta sopra una camera.',
        'Avvisi, impostazioni e app aperti sopra una camera occupano tutto lo schermo.',
      ],
    },
  },
  {
    version: '0.1.269',
    date: '2027-01-02',
    notes: {
      en: [
        'Devices widget: a running command no longer blocks the other buttons.',
        'Devices widgets: choose which values are shown, also from inside a container.',
        'New "To fix" widget: batteries, consumables and offline devices.',
        'Edit Widget: the widget\'s own settings come first, then the devices.',
        'Ready for editing dashboards in the app.',
      ],
      it: [
        'Widget Dispositivi: un comando in corso non blocca più gli altri pulsanti.',
        'Widget Dispositivi: scegli quali valori mostrare, anche dentro un contenitore.',
        'Nuovo widget "Da sistemare": batterie, consumabili e dispositivi offline.',
        'Modifica widget: prima le impostazioni del widget, poi i dispositivi.',
        'Pronta per modificare le dashboard dall’app.',
      ],
    },
  },
  {
    version: '0.1.268',
    date: '2027-01-01',
    notes: {
      en: [
        'Cameras reopens on the page you left, also a camera or a grid.',
        'A camera no longer plays behind another app.',
        'Live sound with the Dominevo protocol breaks up less on iPhone.',
      ],
      it: [
        "Telecamere si riapre sulla pagina che hai lasciato, anche una telecamera o una griglia.",
        "Una telecamera non va più avanti dietro un'altra app.",
        "L'audio dal vivo col protocollo Dominevo si interrompe meno su iPhone.",
      ],
    },
  },
  {
    version: '0.1.267',
    date: '2027-01-01',
    notes: {
      en: [
        'Lock-screen calendar: easier to read, one line per event.',
        'Settings > Widgets: choose compact or large text, with a preview of your events.',
        'A device opened from a camera now scrolls in one place, down to its last row.',
      ],
      it: [
        'Calendario sul blocco schermo: più leggibile, una riga per appuntamento.',
        'Impostazioni > Widget: scegli testo compatto o grande, con l’anteprima dei tuoi eventi.',
        'Un dispositivo aperto da una telecamera scorre in un punto solo, fino all’ultima riga.',
      ],
    },
  },
  {
    version: '0.1.266',
    date: '2027-01-01',
    notes: {
      en: ['The app finds the hub again by itself when you change network.'],
      it: ['L’app ritrova da sola l’hub quando cambi rete.'],
    },
  },
  {
    version: '0.1.265',
    date: '2027-01-01',
    notes: {
      en: ['On iPhone, a camera over the Dominevo connection can be heard again.'],
      it: ['Su iPhone si sente di nuovo l’audio delle telecamere con la connessione Dominevo.'],
    },
  },
  {
    version: '0.1.264',
    date: '2027-01-01',
    notes: {
      en: [
        'App settings: Save and Discard stay in view at the bottom, above the keyboard.',
        'App pages: the keyboard no longer covers the field you are typing in.',
        'Widgets: number sensors can be the ends of a gauge.',
        'Media: languages are shown by name, not by code.',
        'The app no longer stops answering touches after an update notice.',
      ],
      it: [
        'Impostazioni delle app: Salva e Annulla restano visibili in basso, sopra la tastiera.',
        'Pagine delle app: la tastiera non copre più il campo in cui scrivi.',
        'Widget: i sensori numerici si possono usare come estremi dell’arco.',
        'Media: le lingue compaiono col nome, non con la sigla.',
        'L’app non smette più di rispondere ai tocchi dopo l’avviso di aggiornamento.',
      ],
    },
  },
  {
    version: '0.1.263',
    date: '2027-01-01',
    notes: {
      en: [
        'Camera page: the player restarts when the floating window closed outside the app.',
        'iPhone: with the Dominevo protocol the live picture starts faster.',
        'Doorbell: choose in the camera panel what it does on your phones.',
        'Long sheets leave more room under the clock.',
      ],
      it: [
        'Pagina telecamera: il video riparte se la finestra mobile si è chiusa fuori dall’app.',
        'iPhone: con il protocollo Dominevo il dal vivo parte prima.',
        'Campanello: nel pannello della telecamera scegli cosa fa sui tuoi telefoni.',
        'I fogli lunghi lasciano più spazio sotto l’orologio.',
      ],
    },
  },
  {
    version: '0.1.262',
    date: '2027-01-01',
    notes: {
      en: [
        'The app no longer ignores every touch when it has just been opened.',
        'In landscape the picture fills the screen after turning the phone quickly.',
        'The admin page no longer stays black after a long time in the background.',
        'Tall sheets in the apps no longer end up under the clock.',
        'The preferred server address is tried first, and Settings says why it is not used.',
        'The sound meter no longer flickers in playback and scrub.',
        'Opening a muted camera should no longer stop the music on your phone.',
      ],
      it: [
        'L’app non ignora più ogni tocco appena aperta.',
        'In orizzontale il video riempie lo schermo anche girando il telefono in fretta.',
        'La pagina Admin non resta più nera dopo molto tempo in background.',
        'I fogli alti delle app non finiscono più sotto l’orologio.',
        'L’indirizzo preferito si prova per primo, e Impostazioni dice perché non è in uso.',
        'Il livello audio non sfarfalla più in riproduzione e scorrimento.',
        'Aprire una telecamera muta non dovrebbe più fermare la musica del telefono.',
      ],
    },
  },
  {
    version: '0.1.261',
    date: '2026-12-31',
    notes: {
      en: [
        'A doorbell call that cannot connect now says so and offers to open the camera.',
        'The doorbell calls switch is off on phones that cannot take them.',
      ],
      it: [
        'Se la chiamata del campanello non si collega, ora lo dice e apre la telecamera.',
        'L’interruttore delle chiamate è spento sui telefoni che non possono riceverle.',
      ],
    },
  },
  {
    version: '0.1.260',
    date: '2026-12-31',
    notes: {
      en: [
        'Doorbell calls also ring on Android, with the phone locked.',
        'A doorbell call is answered with sound both ways on the Dominevo protocol.',
        'A phone nobody is signed in on no longer rings.',
        'The TV remote has a ring of arrows with OK and larger keys.',
        'Media can set the screen brightness and tell when headphones are unplugged.',
      ],
      it: [
        'Le chiamate del campanello suonano anche su Android, a telefono bloccato.',
        'Alla chiamata del campanello si risponde con audio nei due sensi sul protocollo Dominevo.',
        'Un telefono dove nessuno ha fatto l’accesso non suona più.',
        'Il telecomando TV ha l’anello di frecce con OK e tasti più grandi.',
        'Media regola la luminosità dello schermo e sa quando si staccano le cuffie.',
      ],
    },
  },
  {
    version: '0.1.259',
    date: '2026-12-30',
    notes: {
      en: [
        'A command that went out is no longer reported as not sent.',
        'In the browser, dragging a slider no longer presses what is under it.',
        'Ready for the native dashboards: camera pictures, sliders and the TV remote for apps.',
      ],
      it: [
        'Un comando partito non viene più segnalato come non inviato.',
        'Nel browser, trascinare un cursore non preme più ciò che sta sotto.',
        'Pronta per le dashboard native: immagini delle telecamere, cursori e telecomando TV per le app.',
      ],
    },
  },
  {
    version: '0.1.258',
    date: '2026-12-30',
    notes: {
      en: ['Chat answers through the hub again after you leave the app and come back.'],
      it: ['Chat torna a rispondere tramite l\'hub quando esci dall\'app e rientri.'],
    },
  },
  {
    version: '0.1.257',
    date: '2026-12-30',
    notes: {
      en: ['With an updated hub, a doorbell notification arrives at once and its GIF loads inside it.'],
      it: ['Con l\'hub aggiornato, la notifica del campanello arriva subito e la GIF si carica al suo interno.'],
    },
  },
  {
    version: '0.1.256',
    date: '2026-12-29',
    notes: {
      en: [
        'New iPhone widgets: Weather, and Today and tomorrow with events and forecast.',
        'The month widget draws events as bars, with the forecast in each day.',
        'The lock-screen calendar lists four appointments and the all-day events.',
        'A notification can show two live cameras, one tile each (needs a hub update).',
        'An opened notification starts on what its rule chose: live, clip or picture.',
        'Apple Watch: the weather station opens on all its readings.',
      ],
      it: [
        'Nuovi widget iPhone: Meteo, e Oggi e domani con eventi e previsioni.',
        'Il widget del mese disegna gli eventi come barre, con il meteo in ogni giorno.',
        'Il calendario sul blocco schermo elenca quattro impegni e gli eventi del giorno.',
        'Una notifica può mostrare due telecamere live, un riquadro l’una (serve un aggiornamento dell’hub).',
        'Una notifica aperta parte da ciò che la regola ha scelto: live, clip o immagine.',
        'Apple Watch: la stazione meteo si apre su tutte le sue letture.',
      ],
    },
  },
  {
    version: '0.1.255',
    date: '2026-12-29',
    notes: {
      en: [
        'Zooming into a live picture hides everything drawn over it.',
        'An answered doorbell call ends by itself if its screen cannot open.',
        'Cameras is now fully separate from the rest of the app.',
      ],
      it: [
        'Con lo zoom sul live, tutto quello che sta sopra l’immagine si nasconde.',
        'Una chiamata del campanello si chiude da sola se la schermata non si apre.',
        'Cameras ora è del tutto separata dal resto dell’app.',
      ],
    },
  },
  {
    version: '0.1.254',
    date: '2026-12-29',
    notes: {
      en: [
        'Trial, off by default: the Dominevo live protocol, in Cameras > Settings, on this device.',
        'With Dominevo, pick a fixed quality: Automatic still uses WebRTC.',
      ],
      it: [
        'In prova, spento: protocollo live Dominevo, in Cameras > Impostazioni, su questo dispositivo.',
        'Con Dominevo scegli una qualità fissa: Automatica usa ancora WebRTC.',
      ],
    },
  },
  {
    version: '0.1.253',
    date: '2026-12-29',
    notes: {
      en: [
        'The 15m zoom of the camera timeline shows twice the detail.',
        'While you drag the timeline, a clock shows the exact second.',
      ],
      it: [
        'Lo zoom 15m della timeline della telecamera mostra il doppio del dettaglio.',
        'Mentre trascini la timeline, un orologio mostra il secondo esatto.',
      ],
    },
  },
  {
    version: '0.1.252',
    date: '2026-12-29',
    notes: {
      en: [
        'In the browser, drag the camera timeline with the mouse.',
        'In the browser, the wheel and the arrow keys move the timeline by single seconds.',
      ],
      it: [
        'Nel browser puoi trascinare la timeline della telecamera con il mouse.',
        'Nel browser la rotella e le frecce spostano la timeline di un secondo alla volta.',
      ],
    },
  },
  {
    version: '0.1.251',
    date: '2026-12-29',
    notes: {
      en: [
        'The app connects sooner when one of the addresses of your hub does not answer.',
      ],
      it: [
        "L'app si collega prima quando uno degli indirizzi del tuo hub non risponde.",
      ],
    },
  },
  {
    version: '0.1.250',
    date: '2026-12-28',
    notes: {
      en: [
        'Chat asks you before the data of your home goes to an online assistant.',
        'If several online assistants may answer, the request names all of them.',
      ],
      it: [
        'Chat ti chiede il permesso prima di mandare i dati di casa a un assistente online.',
        'Se possono rispondere più assistenti online, la richiesta li nomina tutti.',
      ],
    },
  },
  {
    version: '0.1.249',
    date: '2026-12-28',
    notes: {
      en: [
        'Cameras has a new "Alerts" page: which cameras alert you, and for what.',
        'Turn an alert on or off from there, or stop one camera only for yourself.',
        'The notifications button in the camera controls now does the same.',
        'Alarm notifications are listed there too, and ask before they are turned off.',
      ],
      it: [
        'Cameras ha la nuova pagina "Avvisi": quali telecamere ti avvisano, e per cosa.',
        'Da lì accendi o spegni un avviso, o fermi una telecamera solo per te.',
        'Il pulsante notifiche nei controlli della telecamera ora fa la stessa cosa.',
        'Ci sono anche le notifiche dell’allarme, che chiedono conferma prima di spegnersi.',
      ],
    },
  },
  {
    version: '0.1.248',
    date: '2026-12-28',
    notes: {
      en: [
        'New native page for cameras: last picture, state and "Open the camera".',
        'On that page you can take a new picture or save the one you see.',
        'A privacy mask at rest is no longer counted as a function switched off.',
        'Trial, off by default: the camera page from a separate file, in Settings > Diagnostics.',
      ],
      it: [
        'Nuova pagina nativa delle telecamere: ultima immagine, stato e "Apri la telecamera".',
        'Da quella pagina puoi aggiornare l’immagine o salvare quella che vedi.',
        'Una maschera privacy a riposo non conta più come funzione disattivata.',
        'Prova, spenta all’inizio: pagina della telecamera da file, in Impostazioni > Diagnostica.',
      ],
    },
  },
  {
    version: '0.1.247',
    date: '2026-12-28',
    notes: {
      en: [
        'Apps can now remember the page you had open inside them, once each app is updated to use it.',
        'Keyboard and screen reader use now counts when an app decides which page to remember.',
      ],
      it: [
        'Le app possono ricordare la pagina che avevi aperta al loro interno, quando saranno aggiornate per farlo.',
        'Anche l\'uso da tastiera o con lettore dello schermo conta per decidere quale pagina ricordare.',
      ],
    },
  },
  {
    version: '0.1.246',
    date: '2026-12-28',
    notes: {
      en: [
        'New native pages: generic devices and every kind of switch, those of the cameras included.',
        'If you can only look, you now see the running timer and the "on motion" setting.',
        'A device with a fault still says whether it is on or off.',
        'Registering this phone, opened from an app, no longer stays hidden behind it.',
      ],
      it: [
        'Nuove pagine native: dispositivi generici e ogni tipo di interruttore, compresi quelli delle telecamere.',
        'Chi può solo guardare ora vede il timer in corso e l’impostazione "al movimento".',
        'Un dispositivo con un guasto dice ancora se è acceso o spento.',
        'La registrazione del telefono, aperta da un’app, non resta più nascosta dietro.',
      ],
    },
  },
  {
    version: '0.1.245',
    date: '2026-12-28',
    notes: {
      en: [
        'A camera opened at a moment without a recording goes live and tells you, with a way to try again.',
        'The names of the apps follow the language of the app, offline too.',
        'Android: Back no longer reaches an app that is not on screen.',
        'Ready for Chat answers that open the camera at the moment of an event.',
      ],
      it: [
        'Una telecamera aperta in un momento senza registrazione va in diretta, te lo dice e ti fa riprovare.',
        'I nomi delle app seguono la lingua dell’app, anche senza rete.',
        'Android: Indietro non arriva più a un’app che non è sullo schermo.',
        'Pronta per le risposte della Chat che aprono la telecamera al momento di un evento.',
      ],
    },
  },
  {
    version: '0.1.244',
    date: '2026-12-28',
    notes: {
      en: [
        'New native pages: energy system, services and virtual machines, gateways, containers, weather, notifiers.',
        'Energy: step back through the past days, with totals, sources, battery and charts.',
        'A command you confirm after the device has changed is no longer sent, and the app tells you.',
        'Notification texts: the list of variables is complete again.',
      ],
      it: [
        'Nuove pagine native: impianto energia, servizi e macchine virtuali, gateway, contenitori, meteo, notifiche.',
        'Energia: scorri i giorni passati, con totali, fonti, batteria e grafici.',
        'Un comando confermato dopo che il dispositivo è cambiato non parte più, e l’app te lo dice.',
        'Testi delle notifiche: l’elenco delle variabili è di nuovo completo.',
      ],
    },
  },
  {
    version: '0.1.243',
    date: '2026-12-28',
    notes: {
      en: [
        'In the browser, signing out really signs you out: the next person starts from the sign-in page.',
        'The same when you remove the server from the list.',
      ],
      it: [
        'Nel browser l’uscita ora vale davvero: chi arriva dopo parte dalla pagina di accesso.',
        'Lo stesso quando rimuovi il server dall’elenco.',
      ],
    },
  },
  {
    version: '0.1.242',
    date: '2026-12-27',
    notes: {
      en: [
        'Admin, Calendar, Media and Notifications reopen on the page where you left them, also after a restart.',
        'Cameras reopens on the last section you used. Links and notifications always win.',
        'Edit apps: the title no longer runs under the clock, and moved rows leave no holes.',
        'New native pages: weather station, pet feeder and fountain, updates, buttons, presence.',
      ],
      it: [
        'Admin, Calendario, Media e Notifiche si riaprono dove li avevi lasciati, anche dopo un riavvio.',
        'Cameras si riapre sull’ultima sezione usata. Link e notifiche vincono sempre.',
        'Modifica app: il titolo non finisce più sotto l’ora e le righe spostate non lasciano buchi.',
        'Nuove pagine native: stazione meteo, distributore di cibo, fontanella, aggiornamenti, pulsanti e presenza.',
      ],
    },
  },
  {
    version: '0.1.241',
    date: '2026-12-27',
    notes: {
      en: [
        'The phone’s location permission alone decides when the position is sent: with "Always", also with the app closed.',
        'Settings, This device: one row says what the phone allows and opens its settings.',
        'If you had turned the position off here, the app asks you once before sending it.',
      ],
      it: [
        'Quando inviare la posizione lo decide solo il permesso del telefono: con «Sempre», anche ad app chiusa.',
        'Impostazioni, Questo dispositivo: una riga dice cosa consente il telefono e apre le sue impostazioni.',
        'Se qui avevi spento la posizione, l’app te lo chiede una volta prima di inviarla.',
      ],
    },
  },
  {
    version: '0.1.240',
    date: '2026-12-27',
    notes: {
      en: [
        '"Beta updates" now also chooses the version of each app. Settings and Activity mark the beta ones.',
        'After an update, the apps already on the phone are kept, even when it is full.',
        'If the app closes unexpectedly twice in a row with an app open, that app waits for you to open it.',
      ],
      it: [
        '«Aggiornamenti beta» ora sceglie anche la versione di ogni app. Impostazioni e Attività segnano quelle beta.',
        'Dopo un aggiornamento le app già sul telefono restano, anche quando lo spazio è finito.',
        'Se l’app si chiude in modo imprevisto due volte di seguito con un’app aperta, quella aspetta che la apra tu.',
      ],
    },
  },
  {
    version: '0.1.239',
    date: '2026-12-27',
    notes: {
      en: [
        'Occupancy notifications ask if the count is right. Answer on the iPhone or the Watch, also with the right number.',
        'New widgets: batteries, consumables and devices that do not answer.',
        'For administrators: widgets for the system summary, the cluster, the recordings and the storage.',
        'When another person signs in, the widgets forget what the one before could see.',
      ],
      it: [
        'Le notifiche di occupazione chiedono se il conteggio è giusto. Si risponde da iPhone o Watch, anche col numero esatto.',
        'Nuovi widget: batterie, consumabili e dispositivi che non rispondono.',
        'Per gli amministratori: widget per riepilogo di sistema, cluster, registrazioni e spazio.',
        'Quando accede un’altra persona, i widget dimenticano quello che vedeva la precedente.',
      ],
    },
  },
  {
    version: '0.1.238',
    date: '2026-12-27',
    notes: {
      en: [
        'Apps open at once from the copy on the phone. Newer copies arrive in the background and are used after a restart.',
        'Activity says when an app update is ready and offers the restart. Settings show the version of each app.',
        'If a new copy of an app does not work, the one that worked opens instead.',
        'Alarms, climate, media players and appliances now have their own device page.',
        'Faster opening of cameras (trial) is now in the Cameras settings.',
      ],
      it: [
        'Le app si aprono subito dalla copia sul telefono. Quelle nuove arrivano in secondo piano e si usano dopo un riavvio.',
        'Attività dice quando un’app aggiornata è pronta e propone il riavvio. Nelle impostazioni c’è la versione di ogni app.',
        'Se la copia nuova di un’app non funziona, si apre quella che funzionava.',
        'Allarme, clima, lettori multimediali ed elettrodomestici hanno ora la loro pagina del dispositivo.',
        'L’apertura più veloce delle telecamere (prova) ora è nelle impostazioni di Telecamere.',
      ],
    },
  },
  {
    version: '0.1.237',
    date: '2026-12-27',
    notes: {
      en: [
        'Trial: cameras can open faster. Turn it on in Settings > Advanced > Diagnostics.',
        'Browser: choosing another clip while one is playing now starts it.',
      ],
      it: [
        'Prova: le telecamere possono aprirsi più in fretta. Si accende in Impostazioni > Avanzate > Diagnostica.',
        'Browser: scegliendo un’altra clip mentre una è in riproduzione, ora parte.',
      ],
    },
  },
  {
    version: '0.1.236',
    date: '2026-12-27',
    notes: {
      en: [
        'Notifications: system buttons no longer flash while one opens. After updating, open the Watch app once, then this app.',
        'Lights, locks, plugs, fans, sirens and settings open on a new, faster page with their controls and charts.',
        'Climate: the icon is solid while the device works and only coloured while it waits.',
        'Watch: the lowest and highest values on a round widget are easier to read.',
      ],
      it: [
        'Notifiche: niente più pulsanti di sistema durante l’apertura. Dopo l’aggiornamento apri una volta l’app sul Watch, poi questa.',
        'Luci, serrature, prese, ventole, sirene e impostazioni si aprono su una nuova pagina più veloce, con comandi e grafici.',
        'Clima: l’icona è piena mentre il dispositivo lavora e solo colorata mentre aspetta.',
        'Watch: minimo e massimo di un widget rotondo si leggono meglio.',
      ],
    },
  },
  {
    version: '0.1.235',
    date: '2026-12-26',
    notes: {
      en: ['Timeline: your hub now records how long each move takes, so we can make it faster.'],
      it: ['Timeline: il tuo hub registra quanto dura ogni spostamento, per poterlo rendere più veloce.'],
    },
  },
  {
    version: '0.1.234',
    date: '2026-12-26',
    notes: {
      en: [
        'Widgets: choose the place first; the editor and preview show only that size.',
        'Widgets: one switch for the unit, off by default, and a Duplicate button.',
        'Widgets: each place on the phone and the Watch offers only the widgets made for it.',
        "Watch: tapping a widget opens the device's page.",
        'Settings: a new Assistant page.',
      ],
      it: [
        'Widget: scegli prima il posto; editor e anteprima mostrano solo quella misura.',
        "Widget: un solo interruttore per l'unità, spento all'inizio, e il pulsante Duplica.",
        'Widget: ogni posto su telefono e Watch propone solo i widget fatti per lui.',
        'Watch: toccando un widget si apre la pagina del dispositivo.',
        'Impostazioni: la nuova pagina Assistente.',
      ],
    },
  },
  {
    version: '0.1.233',
    date: '2026-12-26',
    notes: {
      en: [
        'Live video: your hub now records how long each opening takes, so we can make it faster.',
      ],
      it: [
        'Video dal vivo: il tuo hub registra quanto dura ogni apertura, per poterla rendere più veloce.',
      ],
    },
  },
  {
    version: '0.1.232',
    date: '2026-12-26',
    notes: {
      en: [
        'Watch: alarm buttons in the notification, with the unlock check.',
        "Watch: a notification's actions come first, in two columns.",
        'Watch: a button that may open something asks first.',
        'Watch: the review shows its question at once and lets you retry the picture.',
        'Widgets: every style shows more, with readable minimum and maximum.',
        'Widgets: a coloured ring with a marker, and a gauge for the corner of the Watch face.',
      ],
      it: [
        "Watch: pulsanti dell'allarme nella notifica, con il controllo dello sblocco.",
        'Watch: le azioni della notifica vengono prima, su due colonne.',
        'Watch: un pulsante che può aprire qualcosa chiede conferma.',
        'Watch: la revisione mostra subito la domanda e permette di riprovare la foto.',
        'Widget: ogni stile mostra di più, con minimo e massimo leggibili.',
        "Widget: anello colorato con indicatore e misuratore per l'angolo del quadrante.",
      ],
    },
  },
  {
    version: '0.1.231',
    date: '2026-12-26',
    notes: {
      en: [
        'Menus: on a phone every menu opens as a sheet; on a wide window as a card.',
        'Library: filters and tools have the same height and look.',
      ],
      it: [
        'Menu: su telefono ogni menu si apre come foglio; su schermo largo come scheda.',
        'Libreria: filtri e strumenti hanno la stessa altezza e lo stesso aspetto.',
      ],
    },
  },
  {
    version: '0.1.230',
    date: '2026-12-26',
    notes: {
      en: ['Menus: a menu is only as tall as its entries.'],
      it: ['Menu: un menu è alto solo quanto le sue voci.'],
    },
  },
  {
    version: '0.1.229',
    date: '2026-12-26',
    notes: {
      en: [
        'Devices: everyone can open the charts of the devices they can see.',
        'Devices: the page shows a device’s faults and since when it is offline.',
        'Devices: a chart that holds only the recent part says so.',
      ],
      it: [
        'Dispositivi: tutti possono aprire i grafici dei dispositivi che vedono.',
        'Dispositivi: la pagina mostra i guasti e da quando un dispositivo è offline.',
        'Dispositivi: un grafico che contiene solo la parte recente lo dice.',
      ],
    },
  },
  {
    version: '0.1.228',
    date: '2026-12-26',
    notes: {
      en: [
        'Notifications: scrolling an opened notification no longer presses its buttons.',
        'Notifications: the text no longer repeats what the list below already shows.',
        'Alarm notifications: all the other modes are offered; iPhone also marks the current one.',
        'Alarm: arming outside a mode’s schedule says that nothing was armed.',
        'Devices: a native page with controls, charts and maintenance.',
        'Widgets: an optional title on grids and lists, and today’s lowest and highest value.',
        'Widgets: value and range on one page, device names, units that match or can be hidden.',
        'Watch: three-row widgets, readable night colours, larger values, faster updates.',
      ],
      it: [
        'Notifiche: scorrere una notifica aperta non preme più i suoi pulsanti.',
        'Notifiche: il testo non ripete più ciò che l’elenco sotto mostra già.',
        'Notifiche di allarme: ci sono tutte le altre modalità; iPhone segna anche quella attuale.',
        'Allarme: attivare una modalità fuori orario dice che non è stato inserito nulla.',
        'Dispositivi: una pagina nativa con comandi, grafici e manutenzione.',
        'Widget: titolo facoltativo su griglie ed elenchi, minimo e massimo di oggi.',
        'Widget: valore e intervallo in una pagina, nomi dei dispositivi, unità giuste o nascoste.',
        'Watch: widget a tre righe, colori notturni leggibili, valori più grandi, invio più rapido.',
      ],
    },
  },
  {
    version: '0.1.227',
    date: '2026-12-25',
    notes: {
      en: [
        'Menus are drawn in dense glass, with softer corners and as wide as their entries.',
        'Apps: the bottom bar holds up to six entries, Settings included.',
        'Apps: search forgives a typing slip and finds words written together.',
        'In a browser, a link to a section of Media opens that section.',
      ],
      it: [
        'I menu sono in vetro denso, con angoli più morbidi e larghi quanto le loro voci.',
        'App: la barra in basso ospita fino a sei voci, Impostazioni comprese.',
        'App: la ricerca perdona un errore di battitura e trova le parole scritte unite.',
        'Nel browser, un link a una sezione di Media apre quella sezione.',
      ],
    },
  },
  {
    version: '0.1.226',
    date: '2026-12-25',
    notes: {
      en: [
        'Apps: “Reload” is now inside the ⋯ menu, next to “About this app”.',
        'In a browser, a picture opened full screen no longer stays blank.',
        'A camera’s devices no longer show the old rows while the app connects.',
      ],
      it: [
        'App: «Ricarica» ora sta nel menu ⋯, accanto a «Informazioni sull’app».',
        'Nel browser, una foto aperta a schermo intero non resta più vuota.',
        'I dispositivi di una telecamera non mostrano più le vecchie righe in caricamento.',
      ],
    },
  },
  {
    version: '0.1.225',
    date: '2026-12-25',
    notes: {
      en: [
        'Position: when the hub does not answer, points stay on the phone until it takes them.',
        'Position: iOS delivers the waiting points even while the app is closed.',
        'Alarm notifications: large mode buttons inside the opened notification.',
        'Notifications: the mute durations are behind one “Mute” button.',
        'Review: zone names are readable, inside their zone.',
        'Review: an answer goes straight on to the next object.',
        'Review: once every answer is saved, the notification also leaves the list.',
        'A lost answer while the sign-in renews no longer signs you out.',
      ],
      it: [
        'Posizione: se l’hub non risponde, i punti restano sul telefono finché li accetta.',
        'Posizione: iOS consegna i punti in attesa anche con l’app chiusa.',
        'Notifiche di allarme: grandi pulsanti delle modalità dentro la notifica aperta.',
        'Notifiche: le durate del silenzio stanno dietro un solo pulsante «Silenzia».',
        'Revisione: i nomi delle zone si leggono, dentro la loro zona.',
        'Revisione: data una risposta, si passa subito all’oggetto successivo.',
        'Revisione: salvate tutte le risposte, la notifica sparisce anche dall’elenco.',
        'Una risposta persa durante il rinnovo dell’accesso non ti fa più uscire.',
      ],
    },
  },
  {
    version: '0.1.224',
    date: '2026-12-25',
    notes: {
      en: [
        'A command with no answer says so, instead of saying that it failed.',
        'After a lost answer, switches, calendar, grids and exports are read again.',
        'Storage: a delete that fails is reported, no longer shown as 0 freed.',
      ],
      it: [
        'Un comando senza risposta lo dice, invece di risultare non riuscito.',
        'Se la risposta si perde, interruttori, calendario, griglie ed esportazioni si rileggono.',
        'Archiviazione: un’eliminazione non riuscita viene segnalata, non più come 0 liberati.',
      ],
    },
  },
  {
    version: '0.1.223',
    date: '2026-12-25',
    notes: {
      en: [
        'Cameras: choose which value and which controls each device row shows.',
        'Notification rules: the picture is the whole scene, the cropped subject or none.',
        'Notification rules: “Ask to confirm” is gone.',
        'Notification rules: the seconds before and after a GIF or clip are kept as you set them.',
        'Phone setup: Continue works at the first tap.',
        'Downloads: a file the hub refuses is reported and no longer saved broken.',
        'A command that cannot be sent within 5 seconds is dropped and never runs later.',
      ],
      it: [
        'Cameras: scegli quale valore e quali comandi mostra la riga di ogni dispositivo.',
        'Regole di notifica: la foto è la scena intera, il soggetto ritagliato o nessuna.',
        'Regole di notifica: tolto «Chiedi conferma».',
        'Regole di notifica: i secondi prima e dopo GIF e clip restano come li imposti.',
        'Configurazione del telefono: Continua funziona al primo tocco.',
        'Download: un file rifiutato dall’hub viene segnalato e non più salvato guasto.',
        'Un comando che non parte entro 5 secondi è annullato e non viene eseguito dopo.',
      ],
    },
  },
  {
    version: '0.1.222',
    date: '2026-12-24',
    notes: {
      en: [
        'Notifications: one Mute button with the durations inside; it closes the notification.',
        'App notifications: their content is downloaded ahead, before you open them.',
        'Detection review: its own panel, target first, path drawn; it closes when you send.',
        'Apple Watch: review a detection from the notification and see the full alarm lists.',
        'Devices widget: Compact, Extended and Squares keep the same look at every size.',
        'Devices widget: a Medium one already placed becomes Compact, with fewer controls.',
        'Signing out deletes your saved content, pictures and unsent positions from the phone.',
        'Positions the hub did not receive stay on the phone and are sent later.',
        'A command given while the hub is unreachable is never sent later on its own.',
        'Cameras: the player is prepared as soon as the app opens.',
      ],
      it: [
        'Notifiche: un solo pulsante Silenzia, con le durate dentro; chiude la notifica.',
        'Notifiche delle app: il contenuto si scarica in anticipo, prima che tu le apra.',
        'Rivedi rilevamento: pannello dedicato, prima il soggetto, percorso; si chiude all\'invio.',
        'Apple Watch: rivedi un rilevamento dalla notifica e vedi le liste allarme complete.',
        'Widget Dispositivi: Compatta, Estesa e Quadrati uguali a ogni dimensione.',
        'Widget Dispositivi: uno medio già presente diventa Compatta, con meno comandi.',
        'Uscendo si cancellano dal telefono contenuti, immagini e posizioni non inviate.',
        'Le posizioni che l\'hub non ha ricevuto restano sul telefono e partono dopo.',
        'Un comando dato con l\'hub irraggiungibile non parte mai da solo più tardi.',
        'Cameras: il player si prepara appena apri l\'app.',
      ],
    },
  },
  {
    version: '0.1.221',
    date: '2026-12-24',
    notes: {
      en: [
        'Home widgets: one flat list of all your devices, with search and their room.',
        'Home widgets: the device you pick is the one the widget shows.',
        'Cameras, Devices tab: editing the list keeps the look of the rows.',
        'Cameras: Restart and Power off have neutral icons and both ask to confirm.',
        'The amber of the light theme is back; heating is now magenta.',
      ],
      it: [
        'Widget nella Home: un solo elenco di tutti i dispositivi, con ricerca e stanza.',
        'Widget nella Home: il dispositivo scelto è quello che il widget mostra.',
        'Cameras, scheda Dispositivi: la modifica mantiene l\'aspetto delle righe.',
        'Cameras: Riavvia e Spegni hanno icone neutre e chiedono entrambi conferma.',
        'Torna l\'ambra del tema chiaro; il riscaldamento ora è magenta.',
      ],
    },
  },
  {
    version: '0.1.220',
    date: '2026-12-24',
    notes: {
      en: [
        'Devices that are on or open are always amber, also in the light theme.',
        'Heating has its own orange-red; cooling stays blue.',
        'Notification controls use the same colours as the app.',
      ],
      it: [
        'I dispositivi accesi o aperti sono sempre ambra, anche nel tema chiaro.',
        'Il riscaldamento ha il suo rosso-arancio; il raffrescamento resta blu.',
        'I comandi nelle notifiche usano gli stessi colori dell\'app.',
      ],
    },
  },
  {
    version: '0.1.219',
    date: '2026-12-24',
    notes: {
      en: [
        'Device rows: volume, mute and the remote are always there for TVs and speakers.',
        'Device rows: a device in an unknown state keeps the normal height and few buttons.',
      ],
      it: [
        'Righe dispositivi: volume, muto e telecomando sempre presenti per TV e casse.',
        'Righe dispositivi: con stato sconosciuto, altezza normale e pochi pulsanti.',
      ],
    },
  },
  {
    version: '0.1.218',
    date: '2026-12-24',
    notes: {
      en: [
        'Administrators choose what a device shows on widgets, Watch and notifications.',
      ],
      it: [
        'Gli amministratori scelgono cosa mostra un dispositivo su widget, Watch e notifiche.',
      ],
    },
  },
  {
    version: '0.1.217',
    date: '2026-12-24',
    notes: {
      en: [
        'Device widgets show names on two lines, with colour on icon and button.',
        'A device whose state is unknown keeps both its controls in the widget.',
        'iPhone: notifications can ask questions you answer without opening the app.',
      ],
      it: [
        'I widget mostrano i nomi su due righe, con il colore su icona e pulsante.',
        'Un dispositivo con stato sconosciuto tiene entrambi i comandi nel widget.',
        "iPhone: le notifiche possono farti domande a cui rispondi senza aprire l'app.",
      ],
    },
  },
  {
    version: '0.1.216',
    date: '2026-12-24',
    notes: {
      en: [
        'Your sign-in is sent only to the hub you are connected to.',
        'With a secure hub, media no longer uses an unencrypted address.',
      ],
      it: [
        "L'accesso viene inviato solo all'hub a cui sei collegato.",
        'Con un hub sicuro, i media non usano più un indirizzo non cifrato.',
      ],
    },
  },
  {
    version: '0.1.215',
    date: '2026-12-24',
    notes: {
      en: [
        'Reloading the page in a browser no longer shows an error.',
        'The desktop app now saves downloaded files itself.',
        'The lock screen calendar picker appears only to those who can see calendars.',
      ],
      it: [
        'Ricaricare la pagina nel browser non mostra più un errore.',
        "L'app desktop ora salva da sé i file scaricati.",
        'La scelta dei calendari nella schermata di blocco appare solo a chi può vederli.',
      ],
    },
  },
  {
    version: '0.1.214',
    date: '2026-12-24',
    notes: {
      en: [
        'The camera app is now called Cameras.',
        'Expanded notifications can show content drawn by the app that sent them.',
        'Review a detection from the expanded notification.',
        'Thermostat controls in a notification show the temperatures.',
        'Live video in a notification starts from the hub\'s fast stream when it is available.',
        'Watch: live view controls are in the system bars.',
        'Calendar widget: a tap on a day or an event opens it.',
        'Fans: oscillation controls on widgets and device pages.',
        'Widgets show a device that stands in for its group.',
      ],
      it: [
        'L\'app delle telecamere ora si chiama Cameras.',
        'Le notifiche espanse possono mostrare contenuti disegnati dall\'app che le invia.',
        'Puoi rivedere un rilevamento dalla notifica espansa.',
        'I controlli del termostato in una notifica mostrano le temperature.',
        'Il video in diretta nella notifica usa lo stream veloce dell\'hub, se disponibile.',
        'Watch: i comandi della diretta sono nelle barre di sistema.',
        'Widget calendario: tocca un giorno o un evento per aprirlo.',
        'Ventilatori: controlli di oscillazione nei widget e nelle pagine dispositivo.',
        'I widget mostrano il dispositivo che rappresenta il suo gruppo.',
      ],
    },
  },
  {
    version: '0.1.213',
    date: '2026-12-24',
    notes: {
      en: [
        'An open app stays as you left it when you come back to the Viewer.',
        'Speech recognition now records why the phone could not listen.',
      ],
      it: [
        'Un\'app aperta resta come l\'avevi lasciata quando torni nel Viewer.',
        'Il riconoscimento vocale ora registra perché il telefono non ha potuto ascoltare.',
      ],
    },
  },
  {
    version: '0.1.212',
    date: '2026-12-24',
    notes: {
      en: ['Device, grid and calendar widgets update much sooner after a tap or a change.'],
      it: ['I widget di dispositivi, griglie e calendario si aggiornano molto prima.'],
    },
  },
  {
    version: '0.1.211',
    date: '2026-12-23',
    notes: {
      en: [
        'On phones each device takes one line, with its state and main commands.',
        'Devices made of several parts keep their own name.',
        'Corrected Italian texts in apps.',
      ],
      it: [
        'Sul telefono ogni dispositivo sta su una riga, con stato e comandi principali.',
        'I dispositivi composti da più parti mantengono il proprio nome.',
        'Corretti i testi italiani nelle app.',
      ],
    },
  },
  {
    version: '0.1.210',
    date: '2026-12-23',
    notes: {
      en: ['Apps can have five entries in the bottom bar, ready for the new Media.'],
      it: ['Le app possono avere cinque voci nella barra in basso, per la nuova Media.'],
    },
  },
  {
    version: '0.1.209',
    date: '2026-12-23',
    notes: {
      en: [
        'Reading aloud uses the best voice installed on the phone, Premium included.',
        'Switches are easier to see in the dark theme, main buttons in the light one.',
      ],
      it: [
        'La lettura usa la voce migliore installata sul telefono, anche Premium.',
        'Interruttori più visibili nel tema scuro, pulsanti principali in quello chiaro.',
      ],
    },
  },
  {
    version: '0.1.208',
    date: '2026-12-23',
    notes: {
      en: [
        'Events: "Show unconfirmed" also lists the detections the system discarded.',
        'An unconfirmed detection shows why it was discarded.',
        'Tab bars scroll to the selected tab.',
      ],
      it: [
        'Eventi: "Mostra non confermati" elenca anche le rilevazioni scartate.',
        'Una rilevazione non confermata mostra perché è stata scartata.',
        'Le barre a schede scorrono fino alla scheda selezionata.',
      ],
    },
  },
  {
    version: '0.1.207',
    date: '2026-12-23',
    notes: {
      en: ['A tap in the calendar widgets opens that day or that event.'],
      it: ['Un tocco nei widget del calendario apre quel giorno o quell’evento.'],
    },
  },
  {
    version: '0.1.206',
    date: '2026-12-22',
    notes: {
      en: [
        'iPhone device widgets: only the button you press shows as loading.',
        'iPhone device widgets show the new state sooner after a command.',
        'The app is ready to get Calendar and Intercom from the hub.',
      ],
      it: [
        'Widget dispositivi su iPhone: in caricamento solo il pulsante premuto.',
        'Widget dispositivi su iPhone: nuovo stato più rapido dopo un comando.',
        "L'app è pronta a ricevere Calendario e Interfono dall'hub.",
      ],
    },
  },
  {
    version: '0.1.205',
    date: '2026-12-22',
    notes: {
      en: [
        'Apps in the drawer can speak and listen, for example for speaking exercises.',
        'The microphone and speech recognition requests now say what they are for.',
        'iPhone notifications without a text no longer show a generic line.',
      ],
      it: [
        'Le app nel menu possono parlare e ascoltare, ad esempio per gli esercizi orali.',
        'Le richieste di microfono e riconoscimento vocale spiegano a cosa servono.',
        'Le notifiche su iPhone senza testo non mostrano più una riga generica.',
      ],
    },
  },
  {
    version: '0.1.204',
    date: '2026-12-22',
    notes: {
      en: [
        'Calendar shows the top bar, so you can switch to the other apps.',
        'The month has a compact view and an expanded one that shows the events.',
        'A tap on an event opens it for editing straight away.',
        'Calendar no longer stops responding after you edit an event.',
        'Long options no longer run off the screen with large text.',
      ],
      it: [
        'Il Calendario mostra la barra in alto, per passare alle altre app.',
        'Il mese ha una vista compatta e una espansa che mostra gli eventi.',
        'Un tocco su un evento lo apre subito in modifica.',
        'Il Calendario non si blocca più dopo la modifica di un evento.',
        'Le opzioni lunghe non escono più dallo schermo con il testo grande.',
      ],
    },
  },
  {
    version: '0.1.203',
    date: '2026-12-22',
    notes: {
      en: [
        'Progress bars stay still when Reduce Motion is on.',
        'Apps in the drawer can keep their content on the device, for use offline.',
      ],
      it: [
        'Le barre di avanzamento restano ferme quando Riduci movimento è attivo.',
        "Le app nel menu possono salvare i contenuti sul dispositivo, per l'uso offline.",
      ],
    },
  },
  {
    version: '0.1.202',
    date: '2026-12-22',
    notes: {
      en: [
        'Watch notification: open the device, or the camera live view, in the app.',
        'Watch notification: open the notification in the app, with its media and actions.',
        'Watch and widgets: commands stay available when the state is unknown.',
      ],
      it: [
        "Notifica sul Watch: apri il dispositivo, o la diretta della telecamera, nell'app.",
        "Notifica sul Watch: apri la notifica nell'app, con immagini e azioni.",
        'Watch e widget: i comandi restano disponibili quando lo stato è sconosciuto.',
      ],
    },
  },
  {
    version: '0.1.201',
    date: '2026-12-22',
    notes: {
      en: [
        'Devices whose state is unknown keep their commands, for example both On and Off.',
        'An unknown state is no longer shown as off, closed or locked.',
      ],
      it: [
        'I dispositivi con stato sconosciuto mantengono i comandi, ad esempio Accendi e Spegni.',
        'Uno stato sconosciuto non appare più come spento, chiuso o bloccato.',
      ],
    },
  },
  {
    version: '0.1.200',
    date: '2026-12-22',
    notes: {
      en: [
        'Camera devices: new row with a large icon, the state and the main commands.',
        'Camera devices: two columns when there is room.',
        'Camera devices: the other controls are on the device page, tap the name.',
      ],
      it: [
        'Dispositivi della telecamera: nuova riga con icona grande, stato e comandi principali.',
        "Dispositivi della telecamera: due colonne quando c'è spazio.",
        'Dispositivi della telecamera: gli altri comandi sono nella pagina, tocca il nome.',
      ],
    },
  },
  {
    version: '0.1.199',
    date: '2026-12-22',
    notes: {
      en: [
        'Device widgets: refresh sooner when a device changes (iOS 26).',
        'Notifications: the open-app button is now round, in the header.',
        'Notifications: the padlock follows what the hub marks as protected.',
        "Camera: linked devices follow the hub's order, no longer by name.",
      ],
      it: [
        'Widget dei dispositivi: si aggiornano prima quando un dispositivo cambia (iOS 26).',
        "Notifiche: il pulsante per aprire l'app ora è tondo, nella testata.",
        "Notifiche: il lucchetto segue ciò che l'hub segna come protetto.",
        "Telecamera: i dispositivi collegati seguono l'ordine dell'hub, non più per nome.",
      ],
    },
  },
  {
    version: '0.1.198',
    date: '2026-12-22',
    notes: {
      en: [
        'Device widgets: new cells with the state, the values and the right buttons per device.',
        'Device widgets: build your own grids in the app and pick them in the widget.',
        'Device widgets: unlock, disarm and garage door open the device page.',
        'Device list widget: pick your devices again if it looks empty.',
        'Watch: several servers, each with its own favourites.',
        'Sign-out also removes the device names kept for the widgets.',
      ],
      it: [
        'Widget dispositivi: nuove celle con stato, valori e i pulsanti giusti per ogni tipo.',
        "Widget dispositivi: crea le tue griglie nell'app e sceglile nel widget.",
        'Widget dispositivi: sblocco, disarmo e garage aprono la pagina del dispositivo.',
        'Widget elenco dispositivi: se appare vuoto, scegli di nuovo i dispositivi.',
        'Watch: più server, ognuno con i suoi preferiti.',
        "Uscendo dall'account si cancellano anche i nomi dei dispositivi usati dai widget.",
      ],
    },
  },
  {
    version: '0.1.197',
    date: '2026-12-22',
    notes: {
      en: ['Notifications: the test notification uses your notification groups.'],
      it: ['Notifiche: la notifica di prova usa i tuoi gruppi di notifica.'],
    },
  },
  {
    version: '0.1.196',
    date: '2026-12-21',
    notes: {
      en: [
        'Notifications: device buttons show at once when you expand a notification.',
        'Notifications: no empty space when a notification has no buttons.',
        'Notifications and Watch: live view opens faster.',
        'Notifications: group pictures appear as the sender.',
        'Lock screen calendar: the next event is bigger, with times and "+N more today".',
        'Calendar widgets: a tap opens the Calendar on that day or event.',
        'Widgets: a tapped control dims until the command is done.',
      ],
      it: [
        'Notifiche: i pulsanti dei dispositivi compaiono subito quando espandi la notifica.',
        'Notifiche: niente spazio vuoto quando una notifica non ha pulsanti.',
        'Notifiche e Watch: il live si apre più in fretta.',
        "Notifiche: l'immagine del gruppo compare come mittente.",
        'Calendario in lock screen: prossimo evento più grande, con orari e "+N altri oggi".',
        'Widget calendario: un tocco apre il Calendario su quel giorno o evento.',
        'Widget: il controllo toccato si attenua finché il comando non è finito.',
      ],
    },
  },
  {
    version: '0.1.195',
    date: '2026-12-21',
    notes: {
      en: [
        'Notifications: only the picture downloads on arrival; a GIF loads when you pick it.',
        'Notifications: buttons, live view and details use the new server links.',
        'Watch: the live view of a notification finds its camera more reliably.',
      ],
      it: [
        "Notifiche: all'arrivo si scarica solo l'immagine; la GIF quando la scegli.",
        'Notifiche: pulsanti, live e dettagli usano i nuovi collegamenti del server.',
        'Watch: il live di una notifica trova la sua telecamera in modo più affidabile.',
      ],
    },
  },
  {
    version: '0.1.194',
    date: '2026-12-21',
    notes: {
      en: [
        'Watch: the notification picture fills its box, with no black band above it.',
        'Device widgets: a cell is as tall as its content; spare room stays at the bottom.',
        'Calendar widget: wider cells and week numbers centred in their row.',
      ],
      it: [
        "Watch: l'immagine della notifica riempie il riquadro, senza banda nera sopra.",
        'Widget dispositivi: ogni cella è alta quanto il contenuto; lo spazio resta in fondo.',
        'Widget calendario: celle più larghe e numeri della settimana centrati.',
      ],
    },
  },
  {
    version: '0.1.193',
    date: '2026-12-21',
    notes: {
      en: ['Device widgets: each widget can read its own server.'],
      it: ['Widget dispositivi: ogni widget può leggere il proprio server.'],
    },
  },
  {
    version: '0.1.192',
    date: '2026-12-21',
    notes: {
      en: [
        'Device widgets: every device keeps the same cell size; spare room stays empty.',
        'Device widgets: less space above the title.',
      ],
      it: [
        'Widget dispositivi: ogni dispositivo ha sempre la stessa cella; lo spazio extra resta vuoto.',
        'Widget dispositivi: meno spazio sopra il titolo.',
      ],
    },
  },
  {
    version: '0.1.191',
    date: '2026-12-21',
    notes: {
      en: [
        'Device widgets: searching for a device no longer stalls the list.',
        'Device widgets: the container filter says it only narrows the picker.',
        'Timeline: an event with no image shows its notification text.',
      ],
      it: [
        'Widget dispositivi: la ricerca di un dispositivo non blocca più la lista.',
        'Widget dispositivi: il filtro contenitore spiega che restringe solo la scelta.',
        "Timeline: un evento senza immagine mostra il testo della notifica.",
      ],
    },
  },
  {
    version: '0.1.190',
    date: '2026-12-21',
    notes: {
      en: [
        'New Calendar app: month, week, day and agenda for the hub calendars.',
        'Create, edit and delete calendar events from the phone.',
        'Plugins can show a notification gallery: snapshots, clips and audio.',
      ],
      it: [
        'Nuova app Calendario: mese, settimana, giorno e agenda dei calendari dell\'hub.',
        'Crea, modifica ed elimina eventi del calendario dal telefono.',
        'I plugin possono mostrare una galleria della notifica: foto, clip e audio.',
      ],
    },
  },
  {
    version: '0.1.189',
    date: '2026-12-21',
    notes: {
      en: ['The app no longer opens on an error screen.'],
      it: ["L'app non si apre più su una schermata di errore."],
    },
  },
  {
    version: '0.1.188',
    date: '2026-12-21',
    notes: {
      en: [
        'New widget looks: full and zoned gauges, colour scales, chart styles and windows.',
        'Create a widget step by step, with a live preview.',
        'Device widgets show a Remote button for devices with a remote.',
      ],
      it: [
        'Nuovi stili widget: indicatori pieni e a zone, scale di colori, grafici con finestra.',
        'Crea un widget passo per passo, con anteprima dal vivo.',
        'I widget dispositivo mostrano il pulsante Telecomando quando disponibile.',
      ],
    },
  },
  {
    version: '0.1.187',
    date: '2026-12-20',
    notes: {
      en: [
        'Device widgets show every value of a weather station or meter.',
        'New large Device widget with all values and controls.',
        'Device pickers group container children and show icons.',
        'Pick a container first to find its devices faster.',
      ],
      it: [
        'I widget dispositivo mostrano tutti i valori di stazioni e contatori.',
        'Nuovo widget Dispositivo grande con tutti i valori e i controlli.',
        'Nei selettori i figli dei container sono raggruppati, con icone.',
        'Scegli prima un container per trovare i suoi dispositivi.',
      ],
    },
  },
  {
    version: '0.1.186',
    date: '2026-12-20',
    notes: {
      en: [
        'Calendar widgets no longer show events twice.',
        'Calendar widgets show only the calendars you picked.',
      ],
      it: [
        'I widget calendario non mostrano più gli eventi due volte.',
        'I widget calendario mostrano solo i calendari che hai scelto.',
      ],
    },
  },
  {
    version: '0.1.185',
    date: '2026-12-20',
    notes: {
      en: [
        'Lock screen and Watch calendar show the day of upcoming events.',
        'New Watch complication: show a widget you designed on your watch face.',
      ],
      it: [
        'Calendario su blocco schermo e Watch: ora indica il giorno dei prossimi eventi.',
        'Nuova complicazione Watch: mostra un widget che hai disegnato sul quadrante.',
      ],
    },
  },
  {
    version: '0.1.184',
    date: '2026-12-20',
    notes: {
      en: ['New Watch complication: show a widget you designed on your watch face.'],
      it: ["Nuova complicazione Watch: mostra un widget che hai disegnato sul quadrante."],
    },
  },
  {
    version: '0.1.183',
    date: '2026-12-20',
    notes: {
      en: [
        'Choose the calendars for lock screen widgets and Watch in Settings → Widgets.',
        'New lock screen calendar widget: add it again if you had one.',
      ],
      it: [
        'Scegli i calendari dei widget del blocco schermo e del Watch in Impostazioni → Widget.',
        'Nuovo widget calendario per il blocco schermo: aggiungilo di nuovo se lo avevi.',
      ],
    },
  },
  {
    version: '0.1.182',
    date: '2026-12-20',
    notes: {
      en: [
        'New Device, Devices grid and Devices list widgets for the home screen.',
        'Widgets control lights, blinds, climate, fans, gates and the alarm.',
        'Locks and alarms ask you to unlock the phone before they run.',
      ],
      it: [
        'Nuovi widget Dispositivo, Griglia e Lista dispositivi per la Home.',
        'I widget comandano luci, tapparelle, clima, ventole, cancelli e allarme.',
        'Serrature e allarmi chiedono di sbloccare il telefono prima di agire.',
      ],
    },
  },
  {
    version: '0.1.181',
    date: '2026-12-20',
    notes: {
      en: [
        'The calendar widget has accent and background colour options.',
        'The calendar widget shows nothing until you choose calendars.',
        'The designed widget lists the widgets you made in the app.',
        'A first example widget is created for you.',
      ],
      it: [
        'Il widget calendario ha le opzioni colore di accento e sfondo.',
        'Il widget calendario resta vuoto finché non scegli i calendari.',
        'Il widget personalizzato elenca i widget creati nell\'app.',
        'Viene creato per te un primo widget di esempio.',
      ],
    },
  },
  {
    version: '0.1.180',
    date: '2026-12-20',
    notes: {
      en: [
        'The calendar widget fills its space again and shows week numbers.',
        'The calendar widget lists your hub calendars.',
        'Rows no longer show a dash for a device whose state is unknown.',
      ],
      it: [
        'Il widget calendario riempie di nuovo lo spazio e mostra i numeri di settimana.',
        'Il widget calendario mostra i calendari dell’hub.',
        'Le righe non mostrano più un trattino per un dispositivo con stato sconosciuto.',
      ],
    },
  },
  {
    version: '0.1.179',
    date: '2026-12-20',
    notes: {
      en: ['New Watch complications: next event, countdown, today and free until.'],
      it: ['Nuove complicazioni Watch: prossimo evento, conto alla rovescia, oggi e libero fino a.'],
    },
  },
  {
    version: '0.1.178',
    date: '2026-12-20',
    notes: {
      en: [
        'Home screen widgets are drawn by one new engine; the calendar widget uses it too.',
        'Widgets you design are checked against the hub before they are saved.',
      ],
      it: [
        'I widget della schermata Home usano un nuovo motore unico, anche quello del calendario.',
        'I widget che crei vengono verificati con l’hub prima di essere salvati.',
      ],
    },
  },
  {
    version: '0.1.177',
    date: '2026-12-20',
    notes: {
      en: ['Discard on an unsaved editor now leaves the screen instead of freezing it.'],
      it: ['Scarta su un editor non salvato ora esce dalla schermata invece di bloccarla.'],
    },
  },
  {
    version: '0.1.176',
    date: '2026-12-20',
    notes: {
      en: [
        'New: design your own widgets and complications in General settings.',
        'Widgets draw the medium size, the watch corner, a camera snapshot and several values.',
      ],
      it: [
        'Novità: crea i tuoi widget e complicazioni nelle impostazioni generali.',
        'I widget disegnano il formato medio, l\'angolo del Watch, uno snapshot e più valori.',
      ],
    },
  },
  {
    version: '0.1.175',
    date: '2026-12-19',
    notes: {
      en: [
        'Watch: the refresh button sits at the bottom of every page and no longer covers rows.',
        'Calendar widget: calendars from the hub show up again.',
      ],
      it: [
        'Watch: il pulsante aggiorna è in basso su ogni pagina e non copre più le righe.',
        'Widget calendario: i calendari dell\'hub compaiono di nuovo.',
      ],
    },
  },
  {
    version: '0.1.174',
    date: '2026-12-19',
    notes: {
      en: [
        'Intercom: the walkie-talkie list and call answers work again.',
        'Watch: toggling a device from the list no longer fails after a quick second tap.',
      ],
      it: [
        'Interfono: la lista walkie-talkie e le risposte alle chiamate funzionano di nuovo.',
        'Watch: accendere o spegnere un dispositivo dalla lista non fallisce più dopo un secondo tocco.',
      ],
    },
  },
  {
    version: '0.1.173',
    date: '2026-12-19',
    notes: {
      en: ['Watch: Settings shows the installed version and build.'],
      it: ['Watch: le Impostazioni mostrano la versione e la build installate.'],
    },
  },
  {
    version: '0.1.172',
    date: '2026-12-19',
    notes: {
      en: [
        'Watch: tap a device icon to switch it; full on and off icons, names use the whole row.',
        'Watch: swipe left for favourite, right for more actions; cameras open the live view.',
        'Watch: a container shows its main device as a full row, with its children below.',
        'Expanded notifications show device rows with the same icon and full name.',
      ],
      it: [
        "Watch: tocca l'icona di un dispositivo per cambiarlo; icone acceso/spento, nome su tutta la riga.",
        'Watch: swipe a sinistra per i preferiti, a destra per altre azioni; le camere aprono la live.',
        'Watch: un contenitore mostra il dispositivo principale come riga intera, con i figli sotto.',
        'Le notifiche estese mostrano i dispositivi con la stessa icona e il nome intero.',
      ],
    },
  },
  {
    version: '0.1.171',
    date: '2026-12-19',
    notes: {
      en: [
        'Walkie-talkie: the iPhone rings as an Intercom call; no push-to-talk badge stays on.',
        'An unanswered walkie call stops ringing after 30 seconds.',
      ],
      it: [
        "Walkie-talkie: l'iPhone squilla come chiamata Interfono; niente più badge push-to-talk.",
        'Una chiamata walkie senza risposta smette di squillare dopo 30 secondi.',
      ],
    },
  },
  {
    version: '0.1.170',
    date: '2026-12-19',
    notes: {
      en: [
        'Track detail: switch the Best shot to the Clip to watch the whole track with audio.',
        'Apple Watch: a Running complication shows time left, end time or progress of an appliance.',
      ],
      it: [
        'Dettaglio traccia: passa dal Best shot alla Clip per vedere tutta la traccia con audio.',
        "Apple Watch: la complicazione In funzione mostra tempo rimasto, fine o avanzamento.",
      ],
    },
  },
  {
    version: '0.1.169',
    date: '2026-12-19',
    notes: {
      en: [
        'Opening a notification with the app closed no longer leaves the screen untouchable.',
        'Playback and timeline: button groups have an edge and a soft shadow.',
        'Apple Watch: a camera with accessories opens on its own tile.',
      ],
      it: [
        "Aprire una notifica ad app chiusa non blocca più i tocchi sullo schermo.",
        'Riproduzione e timeline: i gruppi di pulsanti hanno un bordo e un\'ombra leggera.',
        'Apple Watch: una camera con accessori si apre sul proprio riquadro.',
      ],
    },
  },
  {
    version: '0.1.168',
    date: '2026-12-19',
    notes: {
      en: [
        'Intercom on iPhone, with the app icon on the system channel screen.',
        'Camera page: an Autotrack switch in the PTZ panel when the camera supports it.',
        'Camera bar: linked devices and PTZ stay visible more often on phones.',
        'Playback bar: bigger play controls in the centre.',
        'Apple Watch: swipe a device to set its level, speed or temperature.',
        'Apple Watch: device names use the full row; icons and colours match the app.',
      ],
      it: [
        "Interfono su iPhone, con l'icona dell'app nella schermata del canale.",
        'Pagina camera: interruttore Autotrack nel pannello PTZ se la camera lo supporta.',
        'Barra camera: dispositivi collegati e PTZ restano visibili più spesso sul telefono.',
        'Barra di riproduzione: comandi centrali più grandi.',
        'Apple Watch: scorri un dispositivo per regolarne livello, velocità o temperatura.',
        "Apple Watch: i nomi occupano tutta la riga; icone e colori come nell'app.",
      ],
    },
  },
  {
    version: '0.1.167',
    date: '2026-12-19',
    notes: {
      en: [
        'Groundwork for the household walkie-talkie on iPhone and Apple Watch.',
        'Home Screen widgets read their designs from your account.',
        'Doorbell calls answer with the microphone off; muting keeps the video.',
      ],
      it: [
        'Basi per il walkie-talkie di casa su iPhone e Apple Watch.',
        "I widget della schermata Home leggono i loro modelli dall'account.",
        'Le chiamate del campanello si aprono col microfono spento; il muto non ferma il video.',
      ],
    },
  },
  {
    version: '0.1.166',
    date: '2026-12-19',
    notes: {
      en: [
        'Groundwork for the household walkie-talkie on iPhone and Apple Watch.',
        'Home Screen widgets read their designs from your account.',
      ],
      it: [
        'Basi per il walkie-talkie di casa su iPhone e Apple Watch.',
        "I widget della schermata Home leggono i loro modelli dall'account.",
      ],
    },
  },
  {
    version: '0.1.165',
    date: '2026-12-19',
    notes: {
      en: [
        'Groundwork for the household walkie-talkie on iPhone and Apple Watch.',
        'Home Screen widgets read their designs from your account.',
      ],
      it: [
        'Basi per il walkie-talkie di casa su iPhone e Apple Watch.',
        "I widget della schermata Home leggono i loro modelli dall'account.",
      ],
    },
  },
  {
    version: '0.1.164',
    date: '2026-12-19',
    notes: {
      en: [
        'New calendar widget: agenda, day, week and month, with event names.',
        'Arrows move to the next or previous period; it returns to today on its own.',
        'Show iPhone calendars next to the hub ones, if you allow it.',
      ],
      it: [
        'Nuovo widget calendario: agenda, giorno, settimana e mese, con i nomi degli eventi.',
        'Le frecce passano al periodo dopo o prima; torna da solo a oggi.',
        "Mostra i calendari dell'iPhone accanto a quelli dell'hub, se lo consenti.",
      ],
    },
  },
  {
    version: '0.1.163',
    date: '2026-12-19',
    notes: {
      en: [
        'iPhone widgets show real device values; a missing value shows empty.',
        'A widget tap runs the main action; locks, gates and alarms open the device.',
        'The widget home link opens the cameras.',
      ],
      it: [
        'Widget iPhone: valori reali dei dispositivi; un valore mancante resta vuoto.',
        "Un tocco sul widget esegue l'azione; serrature, cancelli e allarmi aprono il dispositivo.",
        'Il link Home del widget apre le telecamere.',
      ],
    },
  },
  {
    version: '0.1.162',
    date: '2026-12-18',
    notes: {
      en: [
        'Watch: a room shows its devices like the Devices page, grouped by type.',
        'Watch: Back returns to the page you came from, not to the home.',
        'Watch: a device that groups others opens a page with its parts (needs a hub update).',
      ],
      it: [
        'Watch: una stanza mostra i dispositivi come la pagina Dispositivi, per tipo.',
        'Watch: Indietro torna alla pagina da cui arrivi, non alla home.',
        'Watch: un dispositivo che ne raggruppa altri apre una pagina con le sue parti (serve un aggiornamento hub).',
      ],
    },
  },
  {
    version: '0.1.161',
    date: '2026-12-18',
    notes: {
      en: [
        'Watch: the full-screen live view shows one back button, not two.',
      ],
      it: [
        'Watch: il live a schermo intero mostra un solo pulsante indietro, non due.',
      ],
    },
  },
  {
    version: '0.1.160',
    date: '2026-12-18',
    notes: {
      en: [
        'Cameras: the card actions sit on the image, the name gets the full row.',
        'Cameras: the occupancy overlay is gone from the list.',
        'Wall on iPad mini: full screen only from its button, rotation stays free.',
        'Watch: live camera audio plays on the speaker.',
        'Watch: an audio test page in Diagnostics.',
        'iPhone: the playback skip step from 0.1.159 now reaches iOS too.',
      ],
      it: [
        'Camere: le azioni della scheda stanno sull’immagine, il nome ha tutta la riga.',
        'Camere: tolto l’indicatore di occupazione dalla lista.',
        'Wall su iPad mini: schermo intero solo dal pulsante, la rotazione resta libera.',
        'Watch: l’audio live delle camere esce dall’altoparlante.',
        'Watch: una pagina di test audio in Diagnostica.',
        'iPhone: il passo di salto della riproduzione della 0.1.159 arriva anche su iOS.',
      ],
    },
  },
  {
    version: '0.1.159',
    date: '2026-12-18',
    notes: {
      en: [
        'Playback: choose the skip step (1 s to 1 min) from the speed menu; the buttons show it.',
      ],
      it: [
        'Riproduzione: scegli l’ampiezza del salto (da 1 s a 1 min) dal menu velocità; i pulsanti la mostrano.',
      ],
    },
  },
  {
    version: '0.1.158',
    date: '2026-12-18',
    notes: {
      en: [
        'Notification controls: larger icons in bordered tiles tinted by device type.',
        'Watch: live controls sit in the corners, away from the picture.',
        'Watch: device names are shown in full, with colours by device type.',
        'Watch: devices filter by type and room, with a reset button.',
      ],
      it: [
        'Controlli nelle notifiche: icone più grandi in riquadri colorati per tipo.',
        'Watch: i comandi del live stanno negli angoli, fuori dall’immagine.',
        'Watch: nomi dei dispositivi interi, con colori per tipo.',
        'Watch: filtro dei dispositivi per tipo e stanza, con reimposta.',
      ],
    },
  },
  {
    version: '0.1.157',
    date: '2026-12-18',
    notes: {
      en: [
        'Playback bar: the five centre buttons sit exactly in the middle.',
        'Deleting a recording no longer leaves the screen unresponsive.',
        'Extending a selection on the timeline is smooth again.',
        'Watch: camera audio plays on the speaker; cameras follow the phone order.',
      ],
      it: [
        'Barra di riproduzione: i cinque pulsanti centrali sono esattamente al centro.',
        'Cancellare una registrazione non blocca più lo schermo.',
        'Estendere una selezione sulla timeline è di nuovo fluido.',
        'Watch: l’audio delle camere esce dallo speaker; ordine camere come sul telefono.',
      ],
    },
  },
  {
    version: '0.1.156',
    date: '2026-12-18',
    notes: {
      en: [
        'Watch: the thumbnail cache no longer grows across app restarts.',
        'Personal devices: location reports reach the hub again.',
      ],
      it: [
        'Watch: la cache delle miniature non cresce più tra un riavvio e l’altro.',
        'Dispositivi personali: le posizioni arrivano di nuovo all’hub.',
      ],
    },
  },
  {
    version: '0.1.155',
    date: '2026-12-18',
    notes: {
      en: ['Remote: keys follow what the device can really do.'],
      it: ['Telecomando: i tasti seguono ciò che il dispositivo sa fare davvero.'],
    },
  },
  {
    version: '0.1.154',
    date: '2026-12-18',
    notes: {
      en: ['Expanded notifications no longer jump while the image and devices load.'],
      it: ['Le notifiche espanse non saltano più mentre caricano immagine e dispositivi.'],
    },
  },
  {
    version: '0.1.153',
    date: '2026-12-18',
    notes: {
      en: [
        'Watch: camera rows show a snapshot.',
        'Watch: rooms show the icon set in the admin UI.',
        'Watch live view shows the mic only for cameras that can talk back.',
        'Watch: tap a device for its detail page, with every value and control.',
      ],
      it: [
        'Watch: le righe delle telecamere mostrano uno snapshot.',
        "Watch: le stanze mostrano l'icona scelta nell'admin UI.",
        'Watch: nella diretta il microfono appare solo sulle camere con audio bidirezionale.',
        'Watch: tocca un dispositivo per la pagina di dettaglio, con valori e controlli.',
      ],
    },
  },
  {
    version: '0.1.152',
    date: '2026-12-18',
    notes: {
      en: ['Watch: a refresh button on the list pages.'],
      it: ['Watch: pulsante di aggiornamento nelle pagine delle liste.'],
    },
  },
  {
    version: '0.1.151',
    date: '2026-12-18',
    notes: {
      en: [
        'Watch live view pauses when you lower your wrist; listening keeps only the audio.',
        'Watch live view stops after 3 minutes; tap to resume.',
        'Watch live view stops retrying after 30 seconds without a picture.',
      ],
      it: [
        'La live sul Watch va in pausa col polso giù; in ascolto resta solo l’audio.',
        'La live sul Watch si ferma dopo 3 minuti; tocca per riprendere.',
        'La live sul Watch smette di riprovare dopo 30 secondi senza immagine.',
      ],
    },
  },
  {
    version: '0.1.150',
    date: '2026-12-18',
    notes: {
      en: [
        'Watch: a grid home with sections, and lists that stay smooth with many devices.',
        'Watch: rows show the main action; swipe for favourite or extra modes and stop.',
        'Watch: favourites have an outline.',
        'Watch: camera names follow the ones you set on the phone.',
        'Watch live view: controls below the picture, pan when zoomed, audio fixed.',
        'Watch: device filter in its own sheet, with a clear filtered state and reset.',
        'New Watch page in General settings, with a clearer link status.',
        'App menu rows line up with the account row.',
      ],
      it: [
        'Watch: home a griglia con le sezioni e liste fluide anche con molti dispositivi.',
        'Watch: le righe mostrano l’azione principale; swipe per preferito, modalità e stop.',
        'Watch: i preferiti hanno un bordo.',
        'Watch: i nomi delle camere seguono quelli impostati sul telefono.',
        'Watch live: comandi sotto l’immagine, pan con lo zoom, audio sistemato.',
        'Watch: filtro dispositivi in un foglio dedicato, con stato filtrato e reset.',
        'Nuova pagina Watch nelle Impostazioni generali, con stato del collegamento chiaro.',
        'Le righe del menu app sono allineate a quella dell’account.',
      ],
    },
  },
  {
    version: '0.1.149',
    date: '2026-12-18',
    notes: {
      en: [
        'Linked devices show in notifications for 24 hours, even without live view.',
        'Saving a notification rule on the phone keeps its live view and audio.',
        'Playback bar: menus close with a tap outside, play controls sit centred.',
        'Training frames can be taken at any time, live view included.',
        'A deleted recording leaves a gap on the timeline straight away.',
        'Recording the live view no longer reports a failure on long clips.',
        'Sharing an export no longer leaves the screen unresponsive.',
      ],
      it: [
        'I dispositivi collegati restano nelle notifiche per 24 ore, anche senza live.',
        'Salvare una regola di notifica dal telefono mantiene live e audio.',
        'Barra di playback: i menu si chiudono con un tap fuori, i comandi sono centrati.',
        'I frame di training si possono prendere sempre, anche in live.',
        'Una registrazione eliminata lascia subito un vuoto sulla timeline.',
        'Registrare la live non segnala più un errore sulle clip lunghe.',
        'Condividere un export non lascia più lo schermo bloccato.',
      ],
    },
  },
  {
    version: '0.1.148',
    date: '2026-12-18',
    notes: {
      en: ["Apple Watch: a page the hub refuses no longer reads as 'hub not reachable'."],
      it: ["Apple Watch: una pagina rifiutata dall'hub non appare più come 'hub non raggiungibile'."],
    },
  },
  {
    version: '0.1.147',
    date: '2026-12-18',
    notes: {
      en: [
        "Apple Watch: the 'hub not reachable' page now says why.",
        'Apple Watch diagnostics: new web checks over HTTPS.',
      ],
      it: [
        "Apple Watch: la pagina 'hub non raggiungibile' ora indica il motivo.",
        'Diagnostica Apple Watch: nuovi controlli web via HTTPS.',
      ],
    },
  },
  {
    version: '0.1.146',
    date: '2026-12-18',
    notes: {
      en: [
        'Apple Watch: pages load as soon as the watch is paired.',
        'Apple Watch notifications: taps stay in the notification and images use the full height.',
        'Apple Watch notifications: GIFs animate.',
        'Apple Watch notifications name the camera of each event.',
      ],
      it: [
        "Apple Watch: le pagine si caricano appena l'orologio è abbinato.",
        "Notifiche Apple Watch: i tocchi restano nella notifica e le immagini usano tutta l'altezza.",
        'Notifiche Apple Watch: le GIF sono animate.',
        'Le notifiche su Apple Watch indicano la telecamera di ogni evento.',
      ],
    },
  },
  {
    version: '0.1.145',
    date: '2026-12-17',
    notes: {
      en: ['Apple Watch complications and automatic pairing now reach the iPhone build too.'],
      it: ["Complicazioni e abbinamento automatico dell'Apple Watch ora anche nella build per iPhone."],
    },
  },
  {
    version: '0.1.144',
    date: '2026-12-17',
    notes: {
      en: [
        'Apple Watch: complications for the watch face, to open the app or show a device.',
        'Apple Watch: a complication tap opens the device or the app, your choice.',
        'Apple Watch: pairs on its own; its status is in Settings → Account.',
      ],
      it: [
        "Apple Watch: complicazioni per il quadrante, per aprire l'app o vedere un dispositivo.",
        "Apple Watch: il tocco su una complicazione apre il dispositivo o l'app, a tua scelta.",
        "Apple Watch: si abbina da solo; lo stato è in Impostazioni → Account.",
      ],
    },
  },
  {
    version: '0.1.143',
    date: '2026-12-17',
    notes: {
      en: ['Apple Watch pairing no longer says the hub is not connected.'],
      it: ["L'abbinamento dell'Apple Watch non dice più che l'hub non è connesso."],
    },
  },
  {
    version: '0.1.142',
    date: '2026-12-17',
    notes: {
      en: [
        'Apple Watch: new home with Favourites, Cameras, Rooms and Devices pages.',
        'Apple Watch: star a device on the watch, it becomes a favourite on the phone too.',
      ],
      it: [
        'Apple Watch: nuova home con le pagine Preferiti, Telecamere, Stanze e Dispositivi.',
        'Apple Watch: metti la stella a un dispositivo sul Watch, è preferito anche sul telefono.',
      ],
    },
  },
  {
    version: '0.1.141',
    date: '2026-12-17',
    notes: {
      en: ["Apple Watch: control a camera's linked devices from its notification."],
      it: ['Apple Watch: comanda i dispositivi collegati a una telecamera dalla notifica.'],
    },
  },
  {
    version: '0.1.140',
    date: '2026-12-17',
    notes: {
      en: ['Apple Watch: listen to a camera from the live view, next to Talk.'],
      it: ['Apple Watch: ascolta una telecamera dalla vista live, accanto a Parla.'],
    },
  },
  {
    version: '0.1.139',
    date: '2026-12-17',
    notes: {
      en: [
        'Apple Watch: talk through a camera for up to 10 minutes, with no countdown.',
        'Apple Watch: the microphone permission is now in Italian too.',
        'Your position updates more often while you move, even with the app closed.',
        'Media: picture in picture keeps playing when you go back to the home screen.',
        'The Wall tab in full screen hides the status bar again on iPad and iPhone.',
      ],
      it: [
        'Apple Watch: parla da una telecamera fino a 10 minuti, senza conto alla rovescia.',
        'Apple Watch: il permesso del microfono ora è anche in italiano.',
        'La tua posizione si aggiorna più spesso mentre ti muovi, anche ad app chiusa.',
        'Media: il picture in picture continua quando torni alla schermata home.',
        'La scheda Wall a schermo intero nasconde di nuovo la barra di stato su iPad e iPhone.',
      ],
    },
  },
  {
    version: '0.1.138',
    date: '2026-12-17',
    notes: {
      en: [
        'Apple Watch: watch a camera live and talk through it.',
        'Floating bars share one glass look and fit small phones on a single row.',
      ],
      it: [
        'Apple Watch: guarda una telecamera dal vivo e parla attraverso di essa.',
        'Le barre flottanti hanno un unico stile vetro e stanno su una riga anche sui telefoni piccoli.',
      ],
    },
  },
  {
    version: '0.1.137',
    date: '2026-12-17',
    notes: {
      en: ['Answering a doorbell call now shows the call screen over any app.'],
      it: ['Rispondendo a una chiamata del campanello ora vedi la chiamata sopra ogni app.'],
    },
  },
  {
    version: '0.1.136',
    date: '2026-12-17',
    notes: {
      en: ['Notification controls now show the new state of a device after you use them.'],
      it: ['I controlli nelle notifiche ora mostrano il nuovo stato del dispositivo dopo l’uso.'],
    },
  },
  {
    version: '0.1.135',
    date: '2026-12-17',
    notes: {
      en: ['Apple Watch: lighter notification photos, and expired notifications show as missed.'],
      it: ['Apple Watch: foto delle notifiche più leggere, e le notifiche scadute risultano perse.'],
    },
  },
  {
    version: '0.1.134',
    date: '2026-12-17',
    notes: {
      en: ['Apple Watch: notifications show their photos, with a strip to page through them.'],
      it: ['Apple Watch: le notifiche mostrano le foto, con una fila di anteprime da scorrere.'],
    },
  },
  {
    version: '0.1.133',
    date: '2026-12-17',
    notes: {
      en: ['Apple Watch: pair it from the iPhone so it gets its own access to the hub.'],
      it: ["Apple Watch: abbinalo dall'iPhone e avrà un suo accesso all'hub."],
    },
  },
  {
    version: '0.1.132',
    date: '2026-12-17',
    notes: {
      en: ['iPhone: the Apple Watch diagnostics build now reaches TestFlight.'],
      it: ["iPhone: la build con la diagnostica per Apple Watch ora arriva su TestFlight."],
    },
  },
  {
    version: '0.1.131',
    date: '2026-12-17',
    notes: {
      en: ['Apple Watch: a diagnostics test, started from debug settings on the iPhone.'],
      it: ["Apple Watch: un test di diagnostica, avviato dalle impostazioni debug dell'iPhone."],
    },
  },
  {
    version: '0.1.130',
    date: '2026-12-16',
    notes: {
      en: [
        'Wall: resize tiles in place (1×1 to 2×2) on every wall but Motion.',
        'Wall: no limit on live cameras; Motion shows cameras that moved recently.',
        'Wall: the "All" entry is gone.',
      ],
      it: [
        'Wall: ridimensiona i riquadri sul posto (da 1×1 a 2×2) su ogni wall tranne Movimento.',
        'Wall: nessun limite di camere live; Movimento mostra quelle mosse di recente.',
        'Wall: rimossa la voce "Tutte".',
      ],
    },
  },
  {
    version: '0.1.129',
    date: '2026-12-16',
    notes: {
      en: ['New app build with all of today\'s updates included.'],
      it: ['Nuova build dell\'app con tutti gli aggiornamenti di oggi.'],
    },
  },
  {
    version: '0.1.128',
    date: '2026-12-16',
    notes: {
      en: ['iPhone: camera header pills are slim again and centred in the bar.'],
      it: ['iPhone: le pillole dell\'header della camera tornano sottili e centrate.'],
    },
  },
  {
    version: '0.1.127',
    date: '2026-12-16',
    notes: {
      en: ['Camera playback bar fits on one row; record, snapshot and training share one button.'],
      it: ['Barra di riproduzione su una riga; registra, istantanea e training in un pulsante.'],
    },
  },
  {
    version: '0.1.126',
    date: '2026-12-16',
    notes: {
      en: ['Notifications app: test pushes and calls can target any of your servers.'],
      it: ['App Notifiche: push e chiamate di prova verso uno qualsiasi dei tuoi server.'],
    },
  },
  {
    version: '0.1.125',
    date: '2026-12-16',
    notes: {
      en: [
        'Notification live view: talk back through the camera with the mic button.',
        'Notification controls show the same device icons as the app.',
      ],
      it: [
        'Diretta nella notifica: parla dalla camera con il pulsante microfono.',
        'I controlli nella notifica mostrano le stesse icone dell\'app.',
      ],
    },
  },
  {
    version: '0.1.124',
    date: '2026-12-16',
    notes: {
      en: [
        'Camera header: day and camera controls in one pill; nothing cut at the edge.',
      ],
      it: [
        'Header della camera: giorno e camera in una pillola; niente tagliato al bordo.',
      ],
    },
  },
  {
    version: '0.1.123',
    date: '2026-12-16',
    notes: {
      en: [
        'Notification live view: no pause button, audio turns on by itself.',
        'Camera timeline: ‹ › step one day; the camera picker is a simple list.',
      ],
      it: [
        'Diretta nella notifica: niente pausa, l\'audio si attiva da solo.',
        'Timeline della camera: ‹ › per cambiare giorno; scelta camere più semplice.',
      ],
    },
  },
  {
    version: '0.1.122',
    date: '2026-12-16',
    notes: {
      en: ['Timeline steps (±10 s, one frame) are logged to find why playback jumps back.'],
      it: ['I salti della timeline (±10 s, un fotogramma) vengono registrati per capire i riavvolgimenti.'],
    },
  },
  {
    version: '0.1.121',
    date: '2026-12-16',
    notes: {
      en: ['Notification images load on the lock screen when you are on the home network.'],
      it: ['Le immagini delle notifiche si caricano a schermo bloccato anche sulla rete di casa.'],
    },
  },
  {
    version: '0.1.120',
    date: '2026-12-16',
    notes: {
      en: [
        'Notification rules name the lock (who, how) and appliance cycle conditions.',
        'A rule test says when this app cannot check a lock method yet.',
      ],
      it: [
        'Le regole di notifica nominano le condizioni della serratura (chi, come) e del ciclo.',
        'Il test di una regola avvisa quando l\'app non sa ancora verificare un metodo di apertura.',
      ],
    },
  },
  {
    version: '0.1.119',
    date: '2026-12-16',
    notes: {
      en: [
        'Notification images, live view and buttons load with your device sign-in.',
        'An expired notification image or live view says it is no longer available.',
      ],
      it: [
        'Immagini, diretta e pulsanti delle notifiche usano l\'accesso del dispositivo.',
        'Un\'immagine o una diretta scaduta in notifica dice che non è più disponibile.',
      ],
    },
  },
  {
    version: '0.1.118',
    date: '2026-12-16',
    notes: {
      en: [
        'Tab switches have equal-width options of one height.',
        'App timelines: thumbnails, zoom buttons and sharing an entry with a long press.',
      ],
      it: [
        'I selettori a schede hanno opzioni di uguale larghezza e altezza.',
        'Timeline delle app: miniature, pulsanti di zoom e condivisione con pressione lunga.',
      ],
    },
  },
  {
    version: '0.1.117',
    date: '2026-12-16',
    notes: {
      en: [
        'Notification buttons show icons.',
        'Notification controls use two columns, with longer labels.',
        'A notification with no face shows the app icon.',
        'Fixed one cause of silent live audio in notifications.',
      ],
      it: [
        'I pulsanti delle notifiche mostrano le icone.',
        'I controlli nella notifica sono su due colonne, con etichette più lunghe.',
        'Una notifica senza volto mostra l\'icona dell\'app.',
        'Corretta una causa di audio muto nella diretta in notifica.',
      ],
    },
  },
  {
    version: '0.1.116',
    date: '2026-12-16',
    notes: {
      en: ['General settings open straight over the current app, without passing through Cameras.'],
      it: ['Le impostazioni generali si aprono sopra l\'app corrente, senza passare da Telecamere.'],
    },
  },
  {
    version: '0.1.115',
    date: '2026-12-16',
    notes: {
      en: ['First Apple Watch app (preview), installed together with the iPhone app.'],
      it: ['Prima app per Apple Watch (anteprima), installata insieme all\'app iPhone.'],
    },
  },
  {
    version: '0.1.114',
    date: '2026-12-16',
    notes: {
      en: [
        'A notification shows its own title in bold, not the group name.',
        'The mute button on a notification now reads "Mute N min".',
        'Share files to Dominevo from the system share sheet and pick an app.',
      ],
      it: [
        'Una notifica mostra in grassetto il suo titolo, non il nome del gruppo.',
        'Il pulsante per silenziare una notifica ora dice "Silenzia N min".',
        'Condividi file con Dominevo dal menu di sistema e scegli un\'app.',
      ],
    },
  },
  {
    version: '0.1.113',
    date: '2026-12-16',
    notes: {
      en: [
        "A group's image now shows in notifications even before the app opens.",
        'Rule editor camera picker is now the standard sheet, with Select all.',
      ],
      it: [
        "L'immagine di un gruppo compare nelle notifiche anche prima di aprire l'app.",
        "Il selettore camere delle regole è il foglio standard, con Seleziona tutti.",
      ],
    },
  },
  {
    version: '0.1.112',
    date: '2026-12-16',
    notes: {
      en: [
        'The hub now learns the app version right after an update.',
        'A group without an image shows its initial in the notification.',
        'The live view in a notification plays sound when you tap the speaker.',
        'The live view in a notification shows only the camera, without name or extra buttons.',
        'The duplicate test notification is gone from the server settings.',
      ],
      it: [
        "L'hub ora riceve la versione dell'app subito dopo un aggiornamento.",
        "Un gruppo senza immagine mostra la sua iniziale nella notifica.",
        "La diretta nella notifica ha l'audio quando tocchi l'altoparlante.",
        "La diretta nella notifica mostra solo la camera, senza nome né pulsanti extra.",
        "La notifica di prova doppia non c'è più nelle impostazioni del server.",
      ],
    },
  },
  {
    version: '0.1.111',
    date: '2026-12-15',
    notes: {
      en: ['In an expanded notification the icon now has its own column on the left.'],
      it: ['Nella notifica espansa l’icona ha ora una colonna tutta sua a sinistra.'],
    },
  },
  {
    version: '0.1.110',
    date: '2026-12-15',
    notes: {
      en: ['Sheets in apps no longer leave empty space at the bottom.'],
      it: ['I fogli delle app non lasciano più spazio vuoto in fondo.'],
    },
  },
  {
    version: '0.1.109',
    date: '2026-12-15',
    notes: {
      en: [
        'Notification buttons run their action straight from the notification.',
        'Long notifications load their full text when opened.',
        'Notification groups can show their own image.',
      ],
      it: [
        "I pulsanti delle notifiche eseguono l'azione direttamente dalla notifica.",
        'Le notifiche lunghe caricano il testo completo quando le apri.',
        'I gruppi di notifiche possono mostrare la loro immagine.',
      ],
    },
  },
  {
    version: '0.1.108',
    date: '2026-12-15',
    notes: {
      en: ['App screens keep their last row clear of the bottom bar.'],
      it: ["Le schermate delle app non nascondono più l'ultima riga sotto la barra in basso."],
    },
  },
  {
    version: '0.1.107',
    date: '2026-12-15',
    notes: {
      en: ['App timelines load the previous day as you scroll back.'],
      it: ['Le timeline delle app caricano il giorno precedente mentre scorri indietro.'],
    },
  },
  {
    version: '0.1.106',
    date: '2026-12-15',
    notes: {
      en: [
        'General settings open over the current app; closing them returns to it.',
        'An image opened from a notification can always be closed.',
        'Apps can now pick and upload files, with drag and drop on desktop.',
      ],
      it: [
        'Le Impostazioni generali si aprono sopra l’app corrente; chiudendole ci torni.',
        'Un’immagine aperta da una notifica si può sempre chiudere.',
        'Le app ora possono scegliere e caricare file, con trascinamento su desktop.',
      ],
    },
  },
  {
    version: '0.1.105',
    date: '2026-12-15',
    notes: {
      en: [
        'Library: the Media tab is gone; exports and artifacts open the Library.',
        'Notification history now lives in the Notifications app, per rule.',
      ],
      it: [
        'Libreria: la scheda Media non c’è più; esportazioni e artefatti aprono la Libreria.',
        'Lo storico delle notifiche ora è nell’app Notifiche, per regola.',
      ],
    },
  },
  {
    version: '0.1.104',
    date: '2026-12-15',
    notes: {
      en: [
        'Each notification shows its group: Admin, Alarm, Detections or Home.',
        'An expanded notification shows the group or app icon in its header.',
      ],
      it: [
        'Ogni notifica mostra il suo gruppo: Admin, Allarme, Rilevamenti o Casa.',
        'Una notifica espansa mostra l’icona del gruppo o dell’app nell’intestazione.',
      ],
    },
  },
  {
    version: '0.1.103',
    date: '2026-12-15',
    notes: {
      en: [
        'A small Wall timeline panel turns compact: one control bar, short clip rows.',
        'Wall cameras use the low stream on Auto until you enlarge a tile.',
        'Quality and audio set on one camera no longer change the Wall, and back.',
      ],
      it: [
        'Il pannello timeline piccolo della Wall diventa compatto: una barra, righe brevi.',
        'Sulla Wall, Auto usa lo stream basso finché non ingrandisci un riquadro.',
        'Qualità e audio di una telecamera non cambiano più la Wall, e viceversa.',
      ],
    },
  },
  {
    version: '0.1.102',
    date: '2026-12-15',
    notes: {
      en: [
        'Wall fullscreen now uses the whole screen, edge to edge.',
        'Custom camera sizes on the Wall now apply when you tap Done.',
        'Drag the edge of the Wall timeline panel to make it bigger or smaller.',
        'Apps can show formatted text, copy text and share files.',
      ],
      it: [
        'La Wall a schermo intero ora usa tutto lo schermo, da bordo a bordo.',
        'Le dimensioni personalizzate delle telecamere ora si applicano con Fine.',
        'Trascina il bordo del pannello timeline della Wall per ridimensionarlo.',
        'Le app possono mostrare testo formattato, copiare testo e condividere file.',
      ],
    },
  },
  {
    version: '0.1.101',
    date: '2026-12-15',
    notes: {
      en: [
        'Dragging an app in the side bar now drops it where shown, with smooth motion.',
        'Links can open the Notifications app at a specific page.',
        'Opening a link while signed out no longer lands on Cameras after sign-in.',
      ],
      it: [
        'Trascinare un\'app nella barra laterale ora la rilascia dove indicato, fluida.',
        'I link possono aprire l\'app Notifiche su una pagina precisa.',
        'Un link aperto prima dell\'accesso non porta più su Telecamere dopo il login.',
      ],
    },
  },
  {
    version: '0.1.100',
    date: '2026-12-14',
    notes: {
      en: [
        'On desktop, drag an app in the side bar to move it.',
        'Viewer settings now live only inside the Viewer app.',
      ],
      it: [
        'Su desktop, trascina un\'app nella barra laterale per spostarla.',
        'Le impostazioni del Viewer ora sono solo dentro l\'app Viewer.',
      ],
    },
  },
  {
    version: '0.1.99',
    date: '2026-12-14',
    notes: {
      en: [
        'Reorder and hide the apps in the side bar: long press it, or Settings → Apps.',
        'Walls get a Custom layout: make a camera bigger in the new size editor.',
      ],
      it: [
        'Riordina e nascondi le app nella barra: tieni premuto, o Impostazioni → App.',
        'Le griglie hanno un layout Personalizzato: ingrandisci una camera nel nuovo editor.',
      ],
    },
  },
  {
    version: '0.1.98',
    date: '2026-12-14',
    notes: {
      en: ['Appliance notification rules keep their minimum cycle length and energy when saved from the app.'],
      it: ["Le regole di notifica degli elettrodomestici mantengono durata ed energia minime salvando dall'app."],
    },
  },
  {
    version: '0.1.97',
    date: '2026-12-14',
    notes: {
      en: ['Lock notification rules keep their user and method filters when saved from the app.'],
      it: ["Le regole di notifica delle serrature mantengono i filtri su utenti e metodi salvando dall'app."],
    },
  },
  {
    version: '0.1.96',
    date: '2026-12-14',
    notes: {
      en: ['App pages now scroll under the bottom bar instead of stopping above it.'],
      it: ['Le pagine delle app ora scorrono sotto la barra in basso, senza fermarsi sopra.'],
    },
  },
  {
    version: '0.1.95',
    date: '2026-12-14',
    notes: {
      en: [
        'The side bar is wider, with bigger icons, and opens to show app names.',
        'Wall: a closed timeline leaves the screen to the grid; an open one makes room.',
      ],
      it: [
        'La barra laterale è più larga, con icone più grandi, e si apre con i nomi.',
        'Wall: la timeline chiusa lascia lo schermo alla griglia; aperta fa spazio.',
      ],
    },
  },
  {
    version: '0.1.94',
    date: '2026-12-14',
    notes: {
      en: ['A test notification can now include the live view.'],
      it: ['Una notifica di prova può ora includere la diretta.'],
    },
  },
  {
    version: '0.1.93',
    date: '2026-12-14',
    notes: {
      en: [
        'Sign-in shows every address of a hub; pick LAN, http or public.',
        'About lists every component with its version and update state.',
        'The desktop app installs viewer updates again.',
      ],
      it: [
        "L'accesso mostra tutti gli indirizzi di un hub: scegli LAN, http o pubblico.",
        'Informazioni elenca ogni componente con versione e stato di aggiornamento.',
        "L'app desktop installa di nuovo gli aggiornamenti del viewer.",
      ],
    },
  },
  {
    version: '0.1.92',
    date: '2026-12-14',
    notes: {
      en: ['On iPhone, the expanded notification shows its photos and clips again.'],
      it: ['Su iPhone la notifica espansa mostra di nuovo foto e clip.'],
    },
  },
  {
    version: '0.1.91',
    date: '2026-12-14',
    notes: {
      en: [
        'The menu shows you and your server in one row, with a LAN or Remote badge.',
        'The app icon shows the connection state and a bell when notifications are on.',
        'Saved servers you are not connected to show whether they are reachable.',
        'Going back from General settings reopens the menu.',
      ],
      it: [
        'Il menu mostra te e il server in una sola riga, con il badge LAN o Remoto.',
        'L’icona dell’app mostra lo stato della connessione e una campanella per le notifiche.',
        'I server salvati a cui non sei connesso mostrano se sono raggiungibili.',
        'Tornando indietro dalle Impostazioni generali il menu si riapre.',
      ],
    },
  },
  {
    version: '0.1.90',
    date: '2026-12-14',
    notes: {
      en: [
        'Settings → About lists the hub version and the version of every app.',
        'Each app has an About sheet in its ⋯ menu.',
        'An app tile shows a mark when the app needs a newer viewer.',
      ],
      it: [
        'Impostazioni → Info mostra la versione dell’hub e di ogni app.',
        'Ogni app ha una scheda Info nel suo menu ⋯.',
        'Il riquadro di un’app mostra un segno se serve un viewer più recente.',
      ],
    },
  },
  {
    version: '0.1.89',
    date: '2026-12-14',
    notes: {
      en: [
        'A quality you pick is kept away from home; only Auto drops to Low remotely.',
        'The camera page buttons sit in the same glass bar as the Cameras list.',
        'The empty connection button under camera names in the list is gone.',
      ],
      it: [
        'La qualità scelta resta anche fuori casa; solo Auto scende a Bassa.',
        'I pulsanti della pagina camera usano la barra glass della lista Camere.',
        'Tolto il pulsante connessione vuoto sotto il nome nella lista camere.',
      ],
    },
  },
  {
    version: '0.1.88',
    date: '2026-12-14',
    notes: {
      en: [
        'Long-press a notification to see its picture or clip again.',
        'Notifications show the picture first; if it fails, the clip is used.',
        'Play stays in place; record, snapshot and training sit in one block.',
      ],
      it: [
        'Tieni premuta una notifica per rivedere la sua foto o clip.',
        'Le notifiche mostrano prima la foto; se fallisce, usano la clip.',
        'Il play resta fermo; registra, foto e training in un unico blocco.',
      ],
    },
  },
  {
    version: '0.1.87',
    date: '2026-12-14',
    notes: {
      en: [
        'Tabs fit their labels, never truncated',
        'Plugin apps show their logo in the top bar',
        'Live view keeps its audio after a camera reconnects',
      ],
      it: [
        'Le schede si adattano alle etichette, mai troncate',
        'Le app plugin mostrano il loro logo nella barra superiore',
        'La vista live mantiene l’audio dopo la riconnessione della telecamera',
      ],
    },
  },
  {
    version: '0.1.86',
    date: '2026-12-13',
    notes: {
      en: [
        'Back from Picture in Picture, the app responds to touch again',
        'Cameras: Appearance and Edit list are chips in the filter row',
        'Notifications: extra diagnostics for the expanded view',
        'Grid: a camera that reconnects now reports why',
      ],
      it: [
        'Tornando dal Picture in Picture l’app risponde di nuovo al tocco',
        'Telecamere: Aspetto e Modifica elenco sono chip nella riga filtri',
        'Notifiche: diagnostica aggiuntiva per la vista estesa',
        'Griglia: una telecamera che si riconnette ora ne segnala il motivo',
      ],
    },
  },
  {
    version: '0.1.85',
    date: '2026-12-13',
    notes: {
      en: [
        'The Wall fills the screen and keeps each camera uncropped',
        'Phone in landscape: the Wall goes full screen, toolbar on tap',
        'Beta updates switch in Settings → About, off by default',
        'Design gallery of the app components, for administrators',
      ],
      it: [
        'Il Wall riempie lo schermo e non ritaglia nessuna telecamera',
        'Telefono in orizzontale: il Wall va a tutto schermo, toolbar al tocco',
        'Interruttore Aggiornamenti beta in Impostazioni → Info, spento di default',
        'Galleria del design dei componenti dell’app, per gli amministratori',
      ],
    },
  },
  {
    version: '0.1.84',
    date: '2026-12-13',
    notes: {
      en: [
        'New Wall tab: saved, per-area and Motion grids behind one picker',
        'The Motion grid keeps tiles in place and swaps only on new motion',
        'Grid timeline on phones too, with clip export',
        'Stream quality now sits in the playback bar; mute stays on the video',
        'Refreshed apps menu with larger tiles',
      ],
      it: [
        'Nuovo tab Wall: griglie salvate, per area e Motion in un unico selettore',
        'La griglia Motion tiene fermi i riquadri e cambia solo con nuovo movimento',
        'Timeline della griglia anche su telefono, con export delle clip',
        'La qualità dello stream è nella barra di riproduzione; il mute resta sul video',
        'Menu delle app rinnovato, con riquadri più grandi',
      ],
    },
  },
  {
    version: '0.1.83',
    date: '2026-12-13',
    notes: {
      en: [
        'Filter cameras by area, with sub-areas nested under their zone',
        'Live controls fit in one row; playback keeps two only when needed',
        "A camera card's actions sit together in one bar",
        'Apps can open a terminal and use the new admin building blocks',
        'Notifications show up to 8 media items, and audio plays in the strip',
      ],
      it: [
        "Filtra le camere per area, con le sottoaree rientrate sotto la zona",
        'I controlli live stanno su una riga; il playback ne usa due solo se serve',
        'Le azioni della card camera stanno insieme in una sola barra',
        'Le app possono aprire un terminale e usare i nuovi blocchi admin',
        "Le notifiche mostrano fino a 8 contenuti e l'audio si ascolta nella barra",
      ],
    },
  },
  {
    version: '0.1.82',
    date: '2026-12-12',
    notes: {
      en: [
        'Expanded notifications show every photo, GIF and clip in a strip',
        'Live view starts from the expanded notification',
        "The camera's actions and linked devices run from the notification",
        'A doorbell ring arrives as a call on iPhone',
      ],
      it: [
        'Le notifiche espanse mostrano foto, GIF e clip in una striscia',
        'La diretta parte dalla notifica espansa',
        'Azioni e dispositivi collegati alla camera si usano dalla notifica',
        "Su iPhone il campanello arriva come una chiamata",
      ],
    },
  },
  {
    version: '0.1.81',
    date: '2026-12-12',
    notes: {
      en: ['The device remote no longer has a full-screen button'],
      it: ['Il telecomando dei dispositivi non ha più il pulsante schermo intero'],
    },
  },
  {
    version: '0.1.80',
    date: '2026-12-12',
    notes: {
      en: [
        'Device-event rules can pick which consumables count, or which to leave out',
        'Saving a rule on the phone keeps its season, holiday and live-view settings',
      ],
      it: [
        'Le regole sugli eventi dei dispositivi scelgono quali consumabili contare o escludere',
        'Salvare una regola dal telefono mantiene stagione, festivi e vista live',
      ],
    },
  },
  {
    version: '0.1.79',
    date: '2026-12-12',
    notes: {
      en: [
        'Notification rules keep and show how long a sensor must stay in a state',
        'Notification rules keep and show a sensor-reading condition',
        'A notification schedule can now end at midnight',
      ],
      it: [
        'Le regole di notifica mantengono e mostrano per quanto un sensore resta in uno stato',
        'Le regole di notifica mantengono e mostrano una condizione sulla lettura di un sensore',
        'Una fascia oraria delle notifiche ora può finire a mezzanotte',
      ],
    },
  },
  {
    version: '0.1.78',
    date: '2026-12-11',
    notes: {
      en: [
        'Server settings now have Account, Security, Notifications and Network tabs',
        'The test notification can carry an image, a GIF or a video of a camera',
      ],
      it: [
        'Le impostazioni del server hanno le schede Account, Sicurezza, Notifiche e Rete',
        'La notifica di prova può includere immagine, GIF o video di una telecamera',
      ],
    },
  },
  {
    version: '0.1.77',
    date: '2026-12-11',
    notes: {
      en: [
        'The bottom bar is the same in every app and stays compact on wide screens',
        'Motion boxes follow the recording during playback',
      ],
      it: [
        'La barra in basso è uguale in ogni app e resta compatta sugli schermi larghi',
        'I riquadri del movimento seguono la registrazione durante la riproduzione',
      ],
    },
  },
  {
    version: '0.1.76',
    date: '2026-12-11',
    notes: {
      en: [
        'Reel, location and highlight filters open in the standard picker',
        'Removing a server also removes this phone from its notifications',
        'Settings: one list with a page per server, account included',
        'Location with the app closed is now an opt-in switch',
        'Notification history shows a preview of each notification',
        'Source, speed, subtitle and track pickers use the standard picker',
      ],
      it: [
        'I filtri di reel, posizione e highlight usano il selettore standard',
        'Rimuovere un server toglie anche questo telefono dalle sue notifiche',
        'Impostazioni: un elenco con una pagina per server, account compreso',
        'La posizione con l\'app chiusa ora si attiva con un interruttore',
        'La cronologia notifiche mostra l\'anteprima di ogni notifica',
        'Sorgente, velocità, sottotitoli e tracce usano il selettore standard',
      ],
    },
  },
  {
    version: '0.1.75',
    date: '2026-12-10',
    notes: {
      en: ['Notifications: each server has its own encryption key on iOS'],
      it: ['Notifiche: ogni server ha la propria chiave di cifratura su iOS'],
    },
  },
  {
    version: '0.1.74',
    date: '2026-12-10',
    notes: {
      en: [
        'Folder fields open a folder browser: tap through folders or type a path',
        'Notifications: each server keeps its own registration',
      ],
      it: [
        'I campi cartella aprono un selettore: sfoglia le cartelle o scrivi un percorso',
        'Notifiche: ogni server mantiene la propria registrazione',
      ],
    },
  },
  {
    version: '0.1.73',
    date: '2026-12-10',
    notes: {
      en: [
        'Confirmations, notices and prompts use the app dialog instead of the system one',
        'On iOS a dialog closes with its buttons, not with a tap outside',
      ],
      it: [
        "Conferme, avvisi e richieste usano la finestra dell'app invece di quella di sistema",
        'Su iOS una finestra si chiude con i suoi pulsanti, non toccando fuori',
      ],
    },
  },
  {
    version: '0.1.72',
    date: '2026-12-10',
    notes: {
      en: [
        'New filter picker: filters open in a sheet with one search across sections',
        'Event types filter opens as a sheet on the phone',
        'Sheet backdrops match the web: lighter in light theme, darker in dark',
        'Media app: folder fields can be edited again',
        'App logs are saved on the device; share or clear them from Settings → Logs',
      ],
      it: [
        'Nuovo selettore filtri: si aprono in un foglio con una ricerca unica',
        'Il filtro tipi di evento si apre come foglio sul telefono',
        "Sfondo dei fogli come sul web: più chiaro nel tema chiaro, più scuro nello scuro",
        'App media: i campi cartella sono di nuovo modificabili',
        "I log dell'app restano sul dispositivo; condividili o cancellali da Impostazioni → Log",
      ],
    },
  },
  {
    version: '0.1.71',
    date: '2026-12-10',
    notes: {
      en: ['Desktop: the Viewer button works from General settings and Account'],
      it: ['Desktop: il pulsante Viewer funziona da Impostazioni generali e Account'],
    },
  },
  {
    version: '0.1.70',
    date: '2026-12-10',
    notes: {
      en: ['A session the hub no longer accepts now returns to the sign-in screen'],
      it: ['Una sessione non più accettata dall\'hub ora riporta alla schermata di accesso'],
    },
  },
  {
    version: '0.1.69',
    date: '2026-12-10',
    notes: {
      en: ['Notifications can show the camera live: long press to open it'],
      it: ['Le notifiche possono mostrare la camera dal vivo: tieni premuto per aprirla'],
    },
  },
  {
    version: '0.1.68',
    date: '2026-12-10',
    notes: {
      en: ['Phone setup in two steps: permissions, then what to send'],
      it: ['Configurazione del telefono in due passi: permessi, poi cosa inviare'],
    },
  },
  {
    version: '0.1.67',
    date: '2026-12-10',
    notes: {
      en: ['Phone setup waits for sign-in and can be postponed'],
      it: ['La configurazione del telefono attende l\'accesso e si può rimandare'],
    },
  },
  {
    version: '0.1.66',
    date: '2026-12-09',
    notes: {
      en: [
        'Notifications: a new History tab lists the notifications sent to you',
      ],
      it: [
        'Notifiche: la nuova scheda Storico elenca le notifiche inviate a te',
      ],
    },
  },
  {
    version: '0.1.65',
    date: '2026-12-09',
    notes: {
      en: ['List filters are now one multi-select per field, like the Library'],
      it: ['I filtri delle liste sono un menu a scelta multipla per campo, come in Libreria'],
    },
  },
  {
    version: '0.1.64',
    date: '2026-12-09',
    notes: {
      en: ['This phone can report its location, battery and network to your hub'],
      it: ['Questo telefono può inviare posizione, batteria e rete al tuo hub'],
    },
  },
  {
    version: '0.1.62',
    date: '2026-12-09',
    notes: {
      en: [
        'Phone notifications now register through the hub relay, verified by the device',
      ],
      it: [
        'Notifiche sul telefono registrate tramite il relay dell’hub',
      ],
    },
  },
  {
    version: '0.1.61',
    date: '2026-12-09',
    notes: {
      en: [
        'Settings: one page, desktop app version; unused sync removed',
      ],
      it: [
        "Impostazioni: una pagina, versione app desktop; sync inutile rimosso",
      ],
    },
  },
  {
    version: '0.1.60',
    date: '2026-12-09',
    notes: {
      en: [
        'Hub notifications can arrive directly on this phone, with a preview and actions',
      ],
      it: [
        "Le notifiche dell'hub possono arrivare direttamente sul telefono, con anteprima e azioni",
      ],
    },
  },
  {
    version: '0.1.59',
    date: '2026-12-09',
    notes: {
      en: [
        'The hub list on the sign-in screen no longer shows duplicates or addresses that do not answer',
        'On the desktop app, a pending sign-in can be cancelled, and a sign-in window that timed out says so',
      ],
      it: [
        "La lista degli hub nella schermata di accesso non mostra più doppioni né indirizzi che non rispondono",
        "Nell'app desktop un accesso in attesa si può annullare, e una finestra di accesso scaduta lo dice",
      ],
    },
  },
  {
    version: '0.1.58',
    date: '2026-12-09',
    notes: {
      en: [
        'The Notifications app opens again',
        'The media app plays episodes and videos again',
        'Turning audio on in a grid is remembered when you open that camera',
      ],
      it: [
        "L'app Notifiche si apre di nuovo",
        "L'app media riproduce di nuovo episodi e video",
        "L'audio acceso in una griglia viene ricordato quando apri quella camera",
      ],
    },
  },
  {
    version: '0.1.57',
    date: '2026-12-08',
    notes: {
      en: [
        'Viewer inside the Admin, without menu or sign-in',
        'New date and time picker for the camera timeline and the Library',
        'Web apps like the ESPHome Builder open on their own page',
      ],
      it: [
        "Viewer dentro l'Admin, senza menu né accesso",
        'Nuovo selettore di data e ora per la timeline e la Libreria',
        'Le app web come ESPHome Builder si aprono sulla loro pagina',
      ],
    },
  },
  {
    version: '0.1.56',
    date: '2026-12-08',
    notes: {
      en: [
        'Notifications can be turned on in Settings',
        'Rich notifications with images and action buttons',
      ],
      it: [
        'Le notifiche si attivano dalle Impostazioni',
        'Notifiche ricche con immagini e pulsanti di azione',
      ],
    },
  },
  {
    version: '0.1.55',
    date: '2026-12-07',
    notes: {
      en: ['Signing in from the desktop app works again'],
      it: ['L\'accesso dall\'app desktop torna a funzionare'],
    },
  },
  {
    version: '0.1.54',
    date: '2026-12-07',
    notes: {
      en: [
        'Web apps that need the hub session (ESPHome Builder) now open inside the app',
        'Tapping a notification opens the camera even if another app was open',
      ],
      it: [
        'Le app web che usano la sessione dell\'hub (ESPHome Builder) si aprono nell\'app',
        'Toccando una notifica si apre la telecamera anche se era aperta un\'altra app',
      ],
    },
  },
  {
    version: '0.1.53',
    date: '2026-12-06',
    notes: {
      en: ['Player menus no longer rotate the app to portrait', 'Switching app and back reopens the Media app where you left it'],
      it: ['I menu del player non ruotano più l\'app in verticale', 'Cambiando app e tornando, Media si riapre dove eri'],
    },
  },
  {
    version: '0.1.52',
    date: '2026-12-06',
    notes: {
      en: ['One top bar per screen, with the title and actions; the bell is gone'],
      it: ['Una sola barra in alto per schermata, con titolo e azioni; via la campanella'],
    },
  },
  {
    version: '0.1.51',
    date: '2026-12-06',
    notes: {
      en: ['Apps: the page title now sits in the same place on every screen'],
      it: ['App: il titolo della pagina ora è nello stesso punto su ogni schermata'],
    },
  },
  {
    version: '0.1.50',
    date: '2026-12-05',
    notes: {
      en: ['Media app: administrators get the library settings in the app'],
      it: ['App Media: gli amministratori trovano le impostazioni della libreria nell\'app'],
    },
  },
  {
    version: '0.1.49',
    date: '2026-12-05',
    notes: {
      en: [
        'Zigbee and Homematic apps list devices with search, filters, sort and pictures',
        'Password, passkeys and sessions live in Account only; "My access" is gone from the menu',
        'Zigbee and Homematic: name new devices on pairing; device detail with state and events',
      ],
      it: [
        'Le app Zigbee e Homematic elencano i dispositivi con ricerca, filtri, ordine e foto',
        'Password, passkey e sessioni sono solo in Account; "Il mio accesso" non è più nel menu',
        'Zigbee e Homematic: nomina i nuovi dispositivi; dettaglio con stato ed eventi',
      ],
    },
  },
  {
    version: '0.1.48',
    date: '2026-12-05',
    notes: {
      en: [
        'Highlight sound plays on iPad; the Vibration chip is disabled where there is no haptic',
        'A camera left with sound reopens with sound',
      ],
      it: [
        'Il suono dell\'highlight si sente su iPad; la vibrazione è disattivata dove non c\'è',
        'Una telecamera lasciata con audio si riapre con audio',
      ],
    },
  },
  {
    version: '0.1.47',
    date: '2026-12-04',
    notes: {
      en: ['People with shared cameras can star tracks; only admins can edit other track flags'],
      it: ['Chi ha telecamere condivise può mettere la stella alle tracce; gli altri flag solo gli admin'],
    },
  },
  {
    version: '0.1.46',
    date: '2026-12-04',
    notes: {
      en: ['A dot on the side-rail avatar shows LOCAL or REMOTE', 'Media opens again on the phone'],
      it: ["Un pallino sull'avatar della barra laterale indica LOCALE o REMOTO", 'Media si apre di nuovo sul telefono'],
    },
  },
  {
    version: '0.1.45',
    date: '2026-12-04',
    notes: {
      en: ['LOCAL / REMOTE now shows in the account menu, for every app'],
      it: ['LOCALE / REMOTO ora è nel menu account, per ogni app'],
    },
  },
  {
    version: '0.1.44',
    date: '2026-12-04',
    notes: {
      en: [
        'Every screen, Media included, now shares the same top bar',
        'Movie and series pages keep their artwork under a see-through bar',
        'Apps shipped by addons can use more of the Viewer (groundwork for Media)',
        'Library sections follow the permissions the admin set for you',
        'The device remote is available to every user the admin allows',
      ],
      it: [
        'Ogni schermata, Media compreso, usa ora la stessa barra in alto',
        'Le pagine di film e serie mostrano la copertina sotto una barra trasparente',
        'Le app fornite dagli addon usano più parti del Viewer (base per Media)',
        'Le sezioni della Libreria seguono i permessi impostati dall\'admin',
        'Il telecomando dei dispositivi è disponibile per ogni utente abilitato dall\'admin',
      ],
    },
  },
  {
    version: '0.1.43',
    date: '2026-12-04',
    notes: {
      en: [
        'Apps opened from the Viewer show Back, name and Refresh on every screen size',
        'Reload app moved from the account menu to the app bar',
      ],
      it: [
        'Le app aperte dal Viewer mostrano Indietro, nome e Ricarica su ogni schermo',
        'Ricarica app si è spostato dal menu account alla barra dell\'app',
      ],
    },
  },
  {
    version: '0.1.42',
    date: '2026-12-04',
    notes: {
      en: [
        'Camera detail uses the shared top bar: back, date and camera on the left',
        'The "nav bar on stream" setting is gone; extra actions fold into ⋯ when tight',
      ],
      it: [
        'Il dettaglio telecamera usa la barra comune: indietro, data e camera a sinistra',
        'Rimossa l\'opzione "barra sullo stream"; le azioni in più finiscono in ⋯',
      ],
    },
  },
  {
    version: '0.1.41',
    date: '2026-12-04',
    notes: {
      en: [
        'Page actions sit in the top bar: Grids +, Scenes refresh, Library +',
        'Cameras list options open from one top-bar icon; a dot shows an active filter',
      ],
      it: [
        'Le azioni delle pagine stanno nella barra in alto: + Griglie, Scene, Libreria',
        'Le opzioni della lista telecamere da un\'icona in alto; un punto se c\'è un filtro',
      ],
    },
  },
  {
    version: '0.1.40',
    date: '2026-12-04',
    notes: {
      en: [
        'Inner screens share the same top bar: back arrow, title, actions',
        'No more ☰ on inner screens; General settings and Account are full screen',
        'On the web the tab bar links open in a new tab; the bar slides in and out',
        'A plugin that fails to load always offers the way back to the Viewer',
      ],
      it: [
        'Le schermate interne hanno la stessa barra in alto: freccia, titolo, azioni',
        'Niente più ☰ nelle schermate interne; Impostazioni e Account a schermo pieno',
        'Sul web le schede si aprono in una nuova scheda; la barra scorre dentro e fuori',
        'Un plugin che non si carica offre sempre il ritorno al Viewer',
      ],
    },
  },
  {
    version: '0.1.39',
    date: '2026-12-04',
    notes: {
      en: [
        'One top bar on every main screen: avatar, title and the bell',
        'The tab bar stays put; tapping the active tab goes back to its start',
      ],
      it: [
        'Una sola barra in alto su ogni schermata principale: avatar, titolo e campanella',
        'La barra delle schede resta fissa; toccare la scheda attiva torna all’inizio',
      ],
    },
  },
  {
    version: '0.1.38',
    date: '2026-12-04',
    notes: {
      en: ['The web home screen no longer crashes'],
      it: ['La schermata iniziale web non va più in errore'],
    },
  },
  {
    version: '0.1.37',
    date: '2026-12-03',
    notes: {
      en: ['The device info on a camera tile is compact again, with coloured icons', 'Addon apps now sit under the same top bar as every other app'],
      it: ['Le info dispositivo sul riquadro camera sono di nuovo compatte, con icone colorate', "Le app degli addon hanno la stessa barra in alto delle altre app"],
    },
  },
  {
    version: '0.1.36',
    date: '2026-12-03',
    notes: {
      en: ['An addon app that fails to open no longer traps you on its error screen'],
      it: ["Un'app addon che non si apre non ti blocca più sulla schermata di errore"],
    },
  },
  {
    version: '0.1.35',
    date: '2026-12-03',
    notes: {
      en: ['Activity (downloads, updates, exports) is now reachable from every app'],
      it: ['Attività (download, aggiornamenti, esportazioni) ora in ogni app'],
    },
  },
  {
    version: '0.1.34',
    date: '2026-12-03',
    notes: {
      en: ['When an addon app fails to start, the reason reaches the hub logs'],
      it: ["Quando un'app di un addon non parte, il motivo arriva nei log dell'hub"],
    },
  },
  {
    version: '0.1.33',
    date: '2026-12-03',
    notes: {
      en: ['The app can run apps that hub addons provide (preview, admins only)'],
      it: ["L'app può eseguire le app fornite dagli addon dell'hub (anteprima, solo admin)"],
    },
  },
  {
    version: '0.1.32',
    date: '2026-12-03',
    notes: {
      en: ['Apps opened from the menu show only their own page'],
      it: ['Le app aperte dal menu mostrano solo la loro pagina'],
    },
  },
  {
    version: '0.1.31',
    date: '2026-12-05',
    notes: {
      en: ['Media: My list, and cast and details on every title'],
      it: ['Media: La mia lista, e cast e dettagli su ogni titolo'],
    },
  },
  {
    version: '0.1.30',
    date: '2026-12-04',
    notes: {
      en: ['Media: titles and descriptions now follow the app language.'],
      it: ['Media: titoli e descrizioni seguono ora la lingua dell\'app.'],
    },
  },
  {
    version: '0.1.29',
    date: '2026-12-03',
    notes: {
      en: [
        'Series: season actions as buttons, bigger episode thumbnails with watched mark.',
        'Series: a button jumps to the next episode to watch; tap the cover for details.',
      ],
      it: [
        'Serie: azioni stagione come pulsanti, miniature più grandi con segno di visto.',
        'Serie: un pulsante porta al prossimo episodio da guardare; tocca la copertina.',
      ],
    },
  },
  {
    version: '0.1.28',
    date: '2026-12-04',
    notes: {
      en: [
        'Player: double-tap the sides to skip 10 s, swipe up or down for the volume.',
        'Player: speed, screen lock and subtitle size in a row under the progress bar.',
        'A card offers the next episode in the credits and plays it when this one ends.',
        'Optional "Still watching?" question in the media settings.',
      ],
      it: [
        'Player: doppio tocco ai lati per saltare 10 s, scorri su o giù per il volume.',
        'Player: velocità, blocco schermo e dimensione sottotitoli sotto la barra.',
        'Una scheda propone il prossimo episodio nei titoli e lo avvia alla fine.',
        'Domanda facoltativa "Stai ancora guardando?" nelle impostazioni media.',
      ],
    },
  },
  {
    version: '0.1.27',
    date: '2026-12-03',
    notes: {
      en: [
        'The player picks audio and subtitle tracks, and the playback speed.',
        'Set a preferred audio and subtitle language in the media settings.',
        'Picture in picture, also when you leave the app while playing.',
        'Episodes show their overview when the hub provides it.',
      ],
      it: [
        'Il player sceglie tracce audio e sottotitoli e la velocità di riproduzione.',
        'Imposta lingua audio e sottotitoli preferite nelle impostazioni media.',
        'Picture in picture, anche quando esci dall\'app durante la riproduzione.',
        'Gli episodi mostrano la trama quando l\'hub la fornisce.',
      ],
    },
  },
  {
    version: '0.1.26',
    date: '2026-12-03',
    notes: {
      en: ['Movies open a detail page; the play button on the cover still plays.'],
      it: ['I film aprono una pagina di dettaglio; il pulsante play sulla copertina avvia la riproduzione.'],
    },
  },
  {
    version: '0.1.25',
    date: '2026-12-03',
    notes: {
      en: [
        'Continue watching shows one card per series and opens it.',
        'A play button on the cover resumes playback.',
        'Mark a series, season, movie or episode as watched or not.',
        'Episodes without a picture show the series artwork.',
      ],
      it: [
        'Continua a guardare mostra una scheda per serie e la apre.',
        'Un pulsante play sulla copertina riprende la riproduzione.',
        'Segna serie, stagione, film o episodio come visto o non visto.',
        'Gli episodi senza immagine mostrano la grafica della serie.',
      ],
    },
  },
  {
    version: '0.1.24',
    date: '2026-12-02',
    notes: {
      en: ['Live view shows P 0 when no one is in the scene.', 'Stream stats stay on screen.'],
      it: ['La vista live mostra P 0 con la scena vuota.', 'Le statistiche del flusso restano visibili.'],
    },
  },
  {
    version: '0.1.23',
    date: '2026-12-02',
    notes: {
      en: ['Notifications have a single entry, the bell at the top.'],
      it: ['Le notifiche hanno un solo accesso, la campanella in alto.'],
    },
  },
  {
    version: '0.1.22',
    date: '2026-12-02',
    notes: {
      en: [
        'The Media app opens the media library instead of the Viewer.',
        'Live view overlays show stats, occupancy and viewers again.',
      ],
      it: [
        "L'app Media apre la libreria media invece del Viewer.",
        'Gli overlay della vista live mostrano di nuovo statistiche, presenze e spettatori.',
      ],
    },
  },
  {
    version: '0.1.21',
    date: '2026-12-02',
    notes: {
      en: [
        'Media can stream from the address chosen for it on the Network page.',
        'Bigger app icons in the apps bar, with new icons for Viewer and Media.',
      ],
      it: [
        "I media possono arrivare dall'indirizzo scelto per loro nella pagina Rete.",
        'Icone delle app più grandi nella barra delle app, con nuove icone per Viewer e Media.',
      ],
    },
  },
  {
    version: '0.1.20',
    date: '2026-12-02',
    notes: {
      en: ['New Media app: browse series and movies, play them and resume where you left off.'],
      it: ['Nuova app Media: sfoglia serie e film, guardali e riprendi da dove eri rimasto.'],
    },
  },
  {
    version: '0.1.19',
    date: '2026-12-02',
    notes: {
      en: [
        'The phone menu shows your apps as a scrollable row at the top.',
        'Server, My access and Open at launch in the phone menu work again.',
      ],
      it: [
        'Il menu sul telefono mostra le app in una banda scorrevole in alto.',
        'Server, Il mio accesso e All\'avvio nel menu del telefono funzionano di nuovo.',
      ],
    },
  },
  {
    version: '0.1.18',
    date: '2026-12-02',
    notes: {
      en: [
        'Notification rules can now fire on events from addons.',
        'Snoozes that silence one value of an event show which one.',
      ],
      it: [
        'Le regole di notifica ora possono scattare sugli eventi degli addon.',
        'Gli snooze che silenziano un solo valore mostrano quale.',
      ],
    },
  },
  {
    version: '0.1.17',
    date: '2026-12-02',
    notes: {
      en: [
        'Highlights can now vibrate or play a sound, not only light the border.',
        'Each trigger has its own reactions; audio level picked as Low/Mid/High.',
      ],
      it: [
        'Gli evidenziatori ora possono vibrare o suonare, non solo accendere il bordo.',
        'Ogni evento ha le sue reazioni; livello audio scelto come Basso/Medio/Alto.',
      ],
    },
  },
  {
    version: '0.1.16',
    date: '2026-12-02',
    notes: {
      en: [
        'A slimmer app shell: one thin rail, Settings back in the bottom bar.',
        'General settings now live in the shell, next to your account.',
      ],
      it: [
        'Una shell più snella: una barra sottile e Impostazioni di nuovo nella barra in basso.',
        'Le impostazioni generali ora sono nella shell, accanto al tuo account.',
      ],
    },
  },
  {
    version: '0.1.15',
    date: '2026-12-01',
    notes: {
      en: ['The device info on the video shows its icons again.'],
      it: ["Le info dispositivo sul video mostrano di nuovo le icone."],
    },
  },
  {
    version: '0.1.14',
    date: '2026-12-01',
    notes: {
      en: ['Camera names on the video are one size smaller.', 'The audio level number sits on its own dark capsule and stays readable.'],
      it: ['I nomi delle camere sul video sono di una misura più piccoli.', "Il numero del livello audio ha una sua capsula scura e si legge sempre."],
    },
  },
  {
    version: '0.1.13',
    date: '2026-12-01',
    notes: {
      en: ['Updates always come from your hub; the hidden setting is gone.', 'App icons in the menu refresh when an addon changes them.'],
      it: ["Gli aggiornamenti arrivano sempre dal tuo hub; l'impostazione nascosta non c'è più.", 'Le icone delle app nel menu si aggiornano quando un addon le cambia.'],
    },
  },
  {
    version: '0.1.12',
    date: '2026-12-01',
    notes: {
      en: ['Recording scrub logs playback diagnostics to help fix stalls.', 'Transparent icons in the browser tab and installed web app.'],
      it: ['Lo scrub delle registrazioni registra diagnostica per risolvere i blocchi.', "Icone trasparenti nella scheda del browser e nella web app installata."],
    },
  },
  {
    version: '0.1.11',
    date: '2026-12-01',
    notes: {
      en: ['Hidden option to receive app updates from your hub (diagnostics).'],
      it: ["Opzione nascosta per ricevere gli aggiornamenti dell'app dal tuo hub (diagnostica)."],
    },
  },
  {
    version: '0.1.10',
    date: '2026-12-01',
    notes: {
      en: ['The app menu lists your apps again, with their icons.'],
      it: ['Il menu delle app mostra di nuovo le tue app, con le icone.'],
    },
  },
  {
    version: '0.1.9',
    date: '2026-12-01',
    notes: {
      en: [
        'Long-press the grid toolbar to move it to any side of the screen; it stays there.',
        'On iPad the status bar hides in full-screen camera and wall views.',
        'Dates and times follow the app language and keep your region.',
      ],
      it: [
        'Tieni premuta la barra della griglia per spostarla su un lato dello schermo; resta lì.',
        "Su iPad la barra di stato si nasconde nella camera a schermo intero e nella parete.",
        "Date e orari seguono la lingua dell'app e mantengono la tua regione.",
      ],
    },
  },
  {
    version: '0.1.8',
    date: '2026-11-30',
    notes: {
      en: [
        'Grid tiles show the camera name, including your rename, instead of "Camera N".',
        'The control bar uses a back arrow and distinct hide/show icons.',
        'The audio meter shows its dBFS level again.',
        "A saved server's old public address is refreshed from the hub.",
        'A hub found on the network is reached on the first address that answers.',
        "In the browser, you sign in on your hub's own page.",
      ],
      it: [
        'I riquadri della griglia mostrano il nome della camera, anche rinominata.',
        'La barra usa una freccia indietro e icone distinte per nascondere/mostrare.',
        'Il misuratore audio mostra di nuovo il livello in dBFS.',
        "L'indirizzo pubblico vecchio di un server salvato viene aggiornato dall'hub.",
        "Un hub trovato in rete viene raggiunto sul primo indirizzo che risponde.",
        "Nel browser l'accesso avviene sulla pagina del tuo hub.",
      ],
    },
  },
  {
    version: '0.1.7',
    date: '2026-11-30',
    notes: {
      en: ['The status bar hides again in grids and full-screen camera views on iPhone and iPad.'],
      it: ['La barra di stato si nasconde di nuovo nelle griglie e nella camera a schermo pieno su iPhone e iPad.'],
    },
  },
  {
    version: '0.1.6',
    date: '2026-11-30',
    notes: {
      en: ['The browser no longer asks for the password again after a session renewal.'],
      it: ['Il browser non chiede più di nuovo la password dopo un rinnovo della sessione.'],
    },
  },
  {
    version: '0.1.5',
    date: '2026-11-30',
    notes: {
      en: [
        'Grid tiles show the same overlays as the single view, from one Overlay menu.',
        'Grid tiles draw detection boxes, live and in playback.',
      ],
      it: [
        'Le celle della griglia mostrano gli stessi overlay della vista singola, da un menu Overlay.',
        'Le celle della griglia disegnano i riquadri dei rilevamenti, dal vivo e in riproduzione.',
      ],
    },
  },
  {
    version: '0.1.4',
    date: '2026-11-29',
    notes: {
      en: ['Grids open again when two saved servers share the same grid.'],
      it: ['Le griglie si riaprono quando due server salvati hanno la stessa griglia.'],
    },
  },
  {
    version: '0.1.3',
    date: '2026-11-29',
    notes: {
      en: [
        'Recent strip: medium thumbnails with icons, no title.',
        'Zones follow the zoom on the stream; names stay readable. Motion shown by default.',
        'Track detail: zones and detection box on the full frame.',
        'The launch notes now list every version you skipped.',
      ],
      it: [
        'Striscia Recenti: miniature medie con icone, senza titolo.',
        'Le zone seguono lo zoom nello stream; nomi sempre leggibili. Movimento attivo di default.',
        'Dettaglio traccia: zone e riquadro sul fotogramma intero.',
        'Le novità all\'avvio elencano ogni versione saltata.',
      ],
    },
  },
  {
    version: '0.1.2',
    date: '2026-11-29',
    notes: {
      en: [
        'The app no longer closes right after sign-in on iOS 27.',
        'New Dominevo app icon.',
        'Links to viewer.dominevo.app open straight in the app.',
      ],
      it: [
        "L'app non si chiude più subito dopo l'accesso su iOS 27.",
        'Nuova icona dell\'app Dominevo.',
        'I link a viewer.dominevo.app si aprono direttamente nell\'app.',
      ],
    },
  },
  {
    version: '0.1.1',
    date: '2026-11-28',
    notes: {
      en: [
        'The mini-player snaps to a corner and its timeline spans the full width.',
        'The app under the mini-player stays fully tappable.',
        'Live in the mini-player no longer shows an endless spinner.',
        'New app icon, and an animated start screen in light and dark.',
      ],
      it: [
        'Il mini-player si aggancia a un angolo e la timeline è a tutta larghezza.',
        "L'app sotto il mini-player resta tutta toccabile.",
        'Il live nel mini-player non mostra più la rotella infinita.',
        "Nuova icona dell'app e schermata d'avvio animata, chiara e scura.",
      ],
    },
  },
  {
    version: '0.1.0',
    date: '2026-11-28',
    notes: {
      en: ['New name and icon: Dominevo.'],
      it: ['Nuovo nome e icona: Dominevo.'],
    },
  },
  {
    version: '1.0.743',
    date: '2026-11-27',
    notes: {
      en: [
        'Highlight colours, thickness and hold times are set once in Settings → Viewing.',
        'Each camera and grid picks its own highlight switch, audio level and classes.',
        'Hiding the overlay keeps its state when you show it again.',
        'Overlay panel controls are larger and easier to tap.',
      ],
      it: [
        'Colori, spessore e durate dell\'evidenziazione in Impostazioni → Visione.',
        'Ogni camera e griglia sceglie attivazione, livello audio e classi.',
        'Nascondere l\'overlay ne conserva lo stato quando lo riapri.',
        'I controlli del pannello overlay sono più grandi e facili da toccare.',
      ],
    },
  },
  {
    version: '1.0.742',
    date: '2026-11-27',
    notes: {
      en: [
        'Hub jobs appear in the Activity list, marked with a hub chip.',
        'Apps open on their own page instead of the admin Logs page.',
        'Switching server keeps the app open when the new server has it.',
        'The app drawer separates app choice, navigation and footer.',
        'Menus and popovers are opaque.',
        'Recorded playback time follows the frame on screen.',
      ],
      it: [
        "I job dell'hub compaiono nella lista Attività, con un chip hub.",
        'Le app si aprono sulla loro pagina invece che sui Log dell\'admin.',
        "Cambiando server resta aperta la stessa app, se il server ce l'ha.",
        'Il drawer delle app separa scelta app, navigazione e footer.',
        'Menu e popover sono opachi.',
        "Il tempo della registrazione segue il frame mostrato.",
      ],
    },
  },
  {
    version: '1.0.741',
    date: '2026-11-27',
    notes: {
      en: [
        'Overlays on small cameras no longer shrink below half size.',
        'Apps have a back button in their top strip.',
      ],
      it: [
        'Gli overlay sulle camere piccole non scendono più sotto metà dimensione.',
        'Le app hanno un pulsante Indietro nella barra in alto.',
      ],
    },
  },
  {
    version: '1.0.740',
    date: '2026-11-26',
    notes: {
      en: [
        'Apps are picked from one selector row in the menu.',
        'Addon pages open as apps inside the viewer.',
        'Switching server shows a full-page loader.',
        'Rotating the phone no longer leaves the player half black or the timeline cut.',
        'Playback shows audio level and motion; one audio meter with its dBFS value.',
        'Each overlay can pick its corner and fade; grids get their own Motion switch.',
      ],
      it: [
        'Le app si scelgono da una riga di selezione nel menu.',
        'Le pagine degli addon si aprono come app dentro il viewer.',
        'Il cambio server mostra un caricamento a tutto schermo.',
        'Ruotando il telefono il player non resta mezzo nero né la timeline tagliata.',
        'La riproduzione mostra livello audio e movimento; un solo indicatore audio con i dBFS.',
        'Ogni indicatore sceglie angolo e dissolvenza; le griglie hanno il loro interruttore Motion.',
      ],
    },
  },
  {
    version: '1.0.739',
    date: '2026-11-26',
    notes: {
      en: ['Recorded playback shows detection boxes, motion, occupancy and audio level.'],
      it: ['La riproduzione registrata mostra riquadri, movimento, occupazione e livello audio.'],
    },
  },
  {
    version: '1.0.738',
    date: '2026-11-26',
    notes: {
      en: [
        'Account now holds your certificate, tokens, sessions, passkeys and this device.',
        'Add and remove servers from the menu’s server sheet.',
      ],
      it: [
        'Account ora contiene certificato, token, sessioni, passkey e questo dispositivo.',
        'Aggiungi e rimuovi server dal pannello server del menu.',
      ],
    },
  },
  {
    version: '1.0.737',
    date: '2026-11-26',
    notes: {
      en: [
        'Your avatar, top left, opens the menu; account, server switch and sign-out sit at its bottom.',
        'Auto quality shows the profile it picked next to play, live and recorded.',
        'The fullscreen button hides when the picture already fills the window.',
      ],
      it: [
        'Il tuo avatar, in alto a sinistra, apre il menu; account, cambio server ed esci sono in fondo.',
        'La qualità Auto mostra il profilo scelto accanto al play, in diretta e in registrato.',
        'Il pulsante schermo intero sparisce quando l’immagine riempie già la finestra.',
      ],
    },
  },
  {
    version: '1.0.736',
    date: '2026-11-25',
    notes: {
      en: ['Recorded playback reports each seek to the hub logs, to find slow scrubbing.'],
      it: ['La riproduzione registrata invia ogni salto ai log dell’hub, per trovare lo scrub lento.'],
    },
  },
  {
    version: '1.0.735',
    date: '2026-11-25',
    notes: {
      en: [
        'Each screen shows one top bar, with the tab title in it.',
        'A link to grids or settings opens that page after sign-in.',
      ],
      it: [
        'Ogni schermata ha una sola barra in alto, con il titolo della scheda.',
        'Un link a griglie o impostazioni apre quella pagina dopo l’accesso.',
      ],
    },
  },
  {
    version: '1.0.734',
    date: '2026-11-24',
    notes: {
      en: [
        'New top bar: menu, notifications and account on every list page.',
        'Detail pages get a back button and the menu on the right.',
        'Live, walls and playback use the full screen height.',
        'Quick grid builds the wall right inside the camera screen.',
        'Back or Escape closes the quick wall and keeps you on the camera.',
        'Live view no longer freezes when you return to the app with PiP open.',
        'The apps menu lists every app your hub offers.',
      ],
      it: [
        'Nuova barra in alto: menu, notifiche e account in ogni pagina elenco.',
        'Le pagine di dettaglio hanno il tasto indietro e il menu a destra.',
        'Live, muri e riproduzione usano tutta l’altezza dello schermo.',
        'La griglia rapida crea il muro direttamente nella schermata camera.',
        'Indietro o Esc chiude il muro rapido e resti sulla camera.',
        'Il live non si blocca più tornando nell’app con il PiP aperto.',
        'Il menu app elenca tutte le app offerte dall’hub.',
      ],
    },
  },
  {
    version: '1.0.733',
    date: '2026-11-23',
    notes: {
      en: [
        'Settings in the app menu opens again.',
        'Settings show only in the Viewer; Admin has its own.',
        'Nodes are no longer listed in the app menu.',
      ],
      it: [
        'Impostazioni nel menu app si apre di nuovo.',
        'Le impostazioni compaiono solo nel Viewer; Admin ha le sue.',
        'I nodi non sono più elencati nel menu app.',
      ],
    },
  },
  {
    version: '1.0.732',
    date: '2026-11-23',
    notes: {
      en: [
        'New app menu: switch between Viewer, Admin and your nodes without leaving the app.',
        'Choose which app opens at launch.',
        'Signing out of the viewer also signs you out of Admin.',
      ],
      it: [
        'Nuovo menu app: passa da Viewer ad Admin e ai tuoi nodi senza uscire dall’app.',
        'Scegli quale app aprire all’avvio.',
        'Uscendo dal viewer esci anche da Admin.',
      ],
    },
  },
  {
    version: '1.0.731',
    date: '2026-11-23',
    notes: {
      en: [
        'Web thumbnails and snapshots load again on hubs that require sign-in.',
        'Notification rules can be limited to warning or error device faults.',
        'Connected cars get their own device type label.',
      ],
      it: [
        'Miniature e snapshot web tornano a caricarsi sugli hub che richiedono il login.',
        'Le regole di notifica possono limitarsi ai guasti di tipo avviso o errore.',
        'Le auto connesse hanno la loro etichetta di tipo dispositivo.',
      ],
    },
  },
  {
    version: '1.0.730',
    date: '2026-11-22',
    notes: {
      en: [
        "Overlays sit in the stream's corners, stack without overlap and apply to every camera.",
        'Choose which overlays fade with the controls; only the camera name does by default.',
      ],
      it: [
        'Overlay negli angoli dello stream, senza sovrapposizioni, uguali per ogni camera.',
        'Scegli quali overlay sfumano con i comandi; di base solo il nome della camera.',
      ],
    },
  },
  {
    version: '1.0.729',
    date: '2026-11-21',
    notes: {
      en: [
        'Tap a device row icon to switch it, open a cover or lock; it pulses while moving.',
      ],
      it: [
        "Tocca l'icona di un dispositivo per accenderlo, aprire una tapparella o chiudere.",
      ],
    },
  },
  {
    version: '1.0.728',
    date: '2026-11-20',
    notes: {
      en: [
        'A battery camera starts playing by itself when it is awake.',
        'Notification rules keep fault codes and the alert action when saved here.',
      ],
      it: [
        'Una telecamera a batteria parte da sola quando è sveglia.',
        'Le regole di notifica mantengono codici guasto e azione dell’allarme al salvataggio.',
      ],
    },
  },
  {
    version: '1.0.727',
    date: '2026-11-19',
    notes: {
      en: [
        'Tap a device row or its icon to open it; buttons of one device sit in one group.',
        'Locks get an Open door button; both ask for a second tap to confirm.',
      ],
      it: [
        "Tocca riga o icona di un dispositivo per aprirlo; i pulsanti sono raggruppati.",
        'Le serrature hanno Apri porta; entrambe chiedono un secondo tocco per confermare.',
      ],
    },
  },
  {
    version: '1.0.726',
    date: '2026-11-18',
    notes: {
      en: ['Live view shows every moving area; areas that trigger detection are outlined in orange.'],
      it: ['La vista live mostra ogni area in movimento; quelle che attivano il rilevamento sono arancioni.'],
    },
  },
  {
    version: '1.0.725',
    date: '2026-11-18',
    notes: {
      en: ['Plug-in heaters show their on/off switch next to the timed run.'],
      it: ["Le stufe a presa mostrano l'interruttore accanto all'avvio a tempo."],
    },
  },
  {
    version: '1.0.724',
    date: '2026-11-18',
    notes: {
      en: [
        'Playback resumes at the timeline cursor when you come back to the app.',
        'No more "stream not available" after pulling down the notification shade.',
        'Detection boxes sit on the picture itself on wide and panoramic cameras.',
      ],
      it: [
        "La riproduzione riprende dal cursore della timeline quando torni nell'app.",
        'Niente più "stream non disponibile" dopo aver abbassato la tendina.',
        "I riquadri di rilevamento stanno sull'immagine anche sulle camere panoramiche.",
      ],
    },
  },
  {
    version: '1.0.723',
    date: '2026-11-18',
    notes: {
      en: [
        'Clips open on the newest clip, even if it is days old.',
        'Scrolling back up no longer empties the clip list.',
        'The clip download button is gone from the playback bar.',
      ],
      it: [
        'Le clip si aprono sulla più recente, anche se di giorni fa.',
        'Tornando su la lista delle clip non si svuota più.',
        'Il pulsante di download clip non è più nella barra di riproduzione.',
      ],
    },
  },
  {
    version: '1.0.722',
    date: '2026-11-17',
    notes: {
      en: ['Device info shows the MAC, serial and other identifiers the device declares.'],
      it: ['Le info del dispositivo mostrano MAC, numero di serie e gli altri identificatori dichiarati.'],
    },
  },
  {
    version: '1.0.721',
    date: '2026-11-17',
    notes: {
      en: [
        'Virtual machines, containers and apps show their own icon instead of a generic one.',
        'Saving a notification rule from the phone keeps its tags.',
      ],
      it: [
        'Macchine virtuali, container e app mostrano la loro icona invece di una generica.',
        'Salvare una regola di notifica dal telefono mantiene i suoi tag.',
      ],
    },
  },
  {
    version: '1.0.720',
    date: '2026-11-17',
    notes: {
      en: [
        'A power switch that only reports its state no longer offers Power on / off.',
        'An alarm panel that needs a PIN is read correctly on every hub version.',
        'A clip export that times out waking the camera says so.',
      ],
      it: [
        'Una presa che riporta solo lo stato non offre più Accendi / Spegni.',
        'Una centrale d\'allarme che richiede il PIN è letta bene con ogni versione dell\'hub.',
        'Un export di clip che scade svegliando la camera lo dice.',
      ],
    },
  },
  {
    version: '1.0.719',
    date: '2026-11-17',
    notes: {
      en: [
        'A clip on a sleeping battery camera starts without waking the camera.',
        'Clip downloads appear in Activity, and a recorded clip has a download in the playback bar.',
        'The notification rule editor shows only the fields its destinations can deliver.',
        'Every screen is translated in English and Italian.',
      ],
      it: [
        'Una clip di una camera a batteria addormentata parte senza svegliare la camera.',
        'I download delle clip compaiono in Attività, e una clip registrata ha il download nella barra.',
        'L\'editor delle regole di notifica mostra solo i campi che le destinazioni possono ricevere.',
        'Ogni schermata è tradotta in inglese e in italiano.',
      ],
    },
  },
  {
    version: '1.0.718',
    date: '2026-11-16',
    notes: {
      en: [
        'Remote keys show brand logos, and a key without an icon prints its name.',
        'Tap a device value to edit it in place, with confirm and cancel.',
        'A device whose main control is unavailable no longer shows a fallback control.',
        'Device details scroll as one sheet; interactions are grouped by day.',
      ],
      it: [
        'I tasti del telecomando mostrano i loghi, e un tasto senza icona mostra il nome.',
        'Tocca un valore del dispositivo per modificarlo sul posto, con conferma e annulla.',
        'Un dispositivo con il comando principale non disponibile non mostra un sostituto.',
        'I dettagli del dispositivo scorrono in un solo pannello; interazioni per giorno.',
      ],
    },
  },
  {
    version: '1.0.717',
    date: '2026-11-16',
    notes: {
      en: [
        'Clips from the hub recordings can be downloaded too, with the same button and dialog.',
        'The quick grid panel has the same background as every other sheet.',
        'A device opened from the Cameras controls is the same height as the device sheet.',
      ],
      it: [
        'Anche le clip delle registrazioni dell\'hub si scaricano, con lo stesso pulsante e dialogo.',
        'Il pannello della griglia rapida ha lo stesso sfondo di tutti gli altri pannelli.',
        'Un dispositivo aperto dai controlli Camere ha la stessa altezza del pannello dispositivo.',
      ],
    },
  },
  {
    version: '1.0.716',
    date: '2026-11-16',
    notes: {
      en: ['A recorded clip of a sleeping battery camera plays without waking the camera.'],
      it: ['Una clip registrata di una telecamera a batteria parte senza svegliarla.'],
    },
  },
  {
    version: '1.0.715',
    date: '2026-11-15',
    notes: {
      en: [
        'Clips: download the playing clip from the playback bar, same dialog as the timeline.',
        'Clips mode: the selected clip has one tilted frame instead of two borders.',
        'The quality badge over a playing clip has a solid background and reads on any picture.',
        'Pinching inside a sheet no longer drags it closed.',
      ],
      it: [
        'Clip: scarica la clip in riproduzione dalla barra, con la stessa finestra della timeline.',
        'Modalità clip: la clip selezionata ha una sola cornice inclinata invece di due bordi.',
        'Il badge di qualità sopra una clip ha uno sfondo pieno e si legge su ogni immagine.',
        'Il pinch dentro un pannello non lo trascina più verso la chiusura.',
      ],
    },
  },
  {
    version: '1.0.714',
    date: '2026-11-15',
    notes: {
      en: [
        'Library timeline: the camera picker works, sections resize freely, and the grid fills its space.',
        'Retrain: faster loading, one-step labels, Accept and next, quick confirm in the box list.',
        'Faces and plates share one detail with the original picture; faces can be recomputed against every person.',
        'New filters: person on faces, text on plates, rule on media. Reanalysing samples no longer freezes.',
      ],
      it: [
        'Timeline della libreria: il selettore camere funziona, le sezioni si ridimensionano liberamente e la griglia riempie lo spazio.',
        'Retrain: caricamento più rapido, etichette in un passaggio, Accetta e prossimo, conferma rapida nella lista dei box.',
        'Facce e targhe hanno lo stesso dettaglio con l’immagine originale; una faccia si può ricalcolare su tutte le persone.',
        'Nuovi filtri: persona sulle facce, testo sulle targhe, regola sui media. Rianalizzare i campioni non blocca più.',
      ],
    },
  },
  {
    version: '1.0.713',
    date: '2026-11-14',
    notes: {
      en: [
        'A linked device opened from a camera now fills the whole panel.',
        'Dragging a dial or slider in a device card no longer moves the sheet.',
      ],
      it: [
        'Un dispositivo collegato aperto da una telecamera riempie tutto il pannello.',
        'Trascinare un quadrante o uno slider in una scheda non sposta più il foglio.',
      ],
    },
  },
  {
    version: '1.0.712',
    date: '2026-11-14',
    notes: {
      en: ['Switching device in the open card no longer reloads it.'],
      it: ['Cambiare dispositivo nella scheda aperta non la ricarica più.'],
    },
  },
  {
    version: '1.0.711',
    date: '2026-11-14',
    notes: {
      en: [
        'Debug mode times the device card from tap to visible.',
        'The next device opens in the card already on screen.',
      ],
      it: [
        'La modalità debug misura la scheda dispositivo dal tocco alla comparsa.',
        'Il dispositivo successivo si apre nella scheda già aperta.',
      ],
    },
  },
  {
    version: '1.0.710',
    date: '2026-11-13',
    notes: {
      en: [
        'Number and text devices show their value in the row; tap it to edit.',
        'Automation rows carry Run and an on/off switch, as in the admin.',
        'Device details show just the name; the info button lists provider, type and status.',
      ],
      it: [
        'I dispositivi numero e testo mostrano il valore nella riga; toccala per modificarlo.',
        'Le righe delle automazioni hanno Esegui e un interruttore, come in admin.',
        'I dettagli mostrano solo il nome; il pulsante info elenca provider, tipo e stato.',
      ],
    },
  },
  {
    version: '1.0.709',
    date: '2026-11-13',
    notes: {
      en: [
        'Device details open inside the Devices panel; Back returns to the list.',
        'Device details no longer show an Online badge.',
      ],
      it: [
        'I dettagli di un dispositivo si aprono nel pannello Devices; Indietro torna alla lista.',
        'I dettagli di un dispositivo non mostrano più il badge Online.',
      ],
    },
  },
  {
    version: '1.0.708',
    date: '2026-11-13',
    notes: {
      en: [
        'Gallery: a pinch or a drag no longer counts as a double tap.',
        'The doorbell badge is an overlay option per camera, off by default.',
      ],
      it: [
        'Galleria: un pinch o un trascinamento non vale più come doppio tap.',
        'Il badge del campanello è un’opzione overlay per camera, spenta di default.',
      ],
    },
  },
  {
    version: '1.0.707',
    date: '2026-11-13',
    notes: {
      en: [
        'Zoom stays after you move the picture: resizing the stream no longer counts as a camera change.',
      ],
      it: [
        'Lo zoom resta quando sposti l’immagine: il riquadro che cambia non vale più come cambio camera.',
      ],
    },
  },
  {
    version: '1.0.706',
    date: '2026-11-13',
    notes: {
      en: [
        'Zoom on a camera no longer snaps back to 1x after a pinch or while you move the picture: only a real double tap resets it.',
      ],
      it: [
        'Lo zoom sulla camera non torna più a 1x dopo un pinch o mentre sposti l’immagine: lo azzera solo un vero doppio tap.',
      ],
    },
  },
  {
    version: '1.0.705',
    date: '2026-11-13',
    notes: {
      en: [
        'Device icons follow the device type and role, the same as on the hub: a light switch shows a light.',
        'Climate devices and plug-in heaters keep their controls with the hub’s new device kinds.',
      ],
      it: [
        'Le icone dei dispositivi seguono tipo e ruolo, come sull’hub: un interruttore luce mostra una luce.',
        'Clima e stufette su presa mantengono i loro comandi con i nuovi tipi di dispositivo dell’hub.',
      ],
    },
  },
  {
    version: '1.0.704',
    date: '2026-11-12',
    notes: {
      en: [
        'Device detail opens as a sheet on phones and a dialog on the web.',
      ],
      it: [
        'Il dettaglio dispositivo si apre come foglio sul telefono e finestra sul web.',
      ],
    },
  },
  {
    version: '1.0.703',
    date: '2026-11-11',
    notes: {
      en: [
        'Device detail is the same device card as the hub, with its controls and history.',
        'One device and value picker on every device field.',
      ],
      it: [
        'Il dettaglio dispositivo è la stessa card dell\'hub, con comandi e storico.',
        'Un unico selettore dispositivo e valore su ogni campo dispositivo.',
      ],
    },
  },
  {
    version: '1.0.702',
    date: '2026-11-10',
    notes: {
      en: [
        'Climate rows: mode and temperature. Robots: start/pause and return to base.',
        'Media rows: power, volume and a remote button.',
      ],
      it: [
        'Righe clima: modalità e temperatura. Robot: avvia/pausa e torna alla base.',
        'Righe media: accensione, volume e pulsante telecomando.',
      ],
    },
  },
  {
    version: '1.0.701',
    date: '2026-11-10',
    notes: {
      en: ['Camera device rows show only the device name, no room.'],
      it: ['Le righe dei dispositivi della camera mostrano solo il nome, senza stanza.'],
    },
  },
  {
    version: '1.0.700',
    date: '2026-11-10',
    notes: {
      en: [
        'Device rows show their name again, above the room.',
        'Power row: one on/off button that shows the state, plus Restart.',
      ],
      it: [
        'Le righe dei dispositivi mostrano di nuovo il nome, sopra la stanza.',
        'Riga alimentazione: un solo pulsante acceso/spento con lo stato, più Riavvia.',
      ],
    },
  },
  {
    version: '1.0.699',
    date: '2026-11-10',
    notes: {
      en: [
        'An offline device shows a red Offline badge, no longer looks switched off.',
        'Camera accessories get a power-source row: on, off and restart.',
        'Per-destination notification settings survive an edit from the app.',
      ],
      it: [
        'Un dispositivo offline mostra il badge rosso Offline, non sembra più spento.',
        'Gli accessori della camera hanno la riga alimentazione: accendi, spegni, riavvia.',
        "Le impostazioni per destinazione delle notifiche restano dopo una modifica dall'app.",
      ],
    },
  },
  {
    version: '1.0.698',
    date: '2026-11-10',
    notes: {
      en: ["Your own notification destinations load through the hub's integrations."],
      it: ["Le tue destinazioni di notifica si caricano dalle integrazioni dell'hub."],
    },
  },
  {
    version: '1.0.697',
    date: '2026-11-10',
    notes: {
      en: ['Notification rules and their buttons now run Actions you pick from a list.'],
      it: ['Le regole di notifica e i pulsanti eseguono le Azioni scelte da un elenco.'],
    },
  },
  {
    version: '1.0.696',
    date: '2026-11-10',
    notes: {
      en: [
        'A heat pump shows its own name, not one of its circuits.',
        'Heat pumps can be picked as a device type in notification rules.',
      ],
      it: [
        'Una pompa di calore mostra il suo nome, non quello di un circuito.',
        'Le pompe di calore si possono scegliere come tipo nelle regole di notifica.',
      ],
    },
  },
  {
    version: '1.0.695',
    date: '2026-11-09',
    notes: {
      en: ['Device rows show their quick controls again (shutters, lights, media, vacuums and more).'],
      it: ['Le righe dei dispositivi mostrano di nuovo i comandi rapidi (tapparelle, luci, media, robot e altro).'],
    },
  },
  {
    version: '1.0.694',
    date: '2026-11-08',
    notes: {
      en: [
        'Device rows show one power button that looks off when the device is off.',
        'A TV opens its device card first; the remote is one tap away.',
        'Double tap zooms in on the spot, double tap again to go back; zoom no longer resets.',
        'History charts have a legend, axis values and a tooltip that follows your finger.',
      ],
      it: [
        'Le righe dei dispositivi hanno un solo pulsante di accensione, spento quando è spento.',
        'La TV apre prima la sua scheda; il telecomando è a un tocco.',
        'Doppio tap zooma sul punto, di nuovo per tornare; lo zoom non si resetta più.',
        'I grafici hanno legenda, valori sugli assi e un tooltip che segue il dito.',
      ],
    },
  },
  {
    version: '1.0.693',
    date: '2026-11-08',
    notes: {
      en: [
        'The remote now has its own remote-control icon.',
        'Hold an arrow, volume or channel key and it keeps repeating, like a real remote.',
      ],
      it: [
        'Il telecomando ha una sua icona di telecomando.',
        'Tieni premuta una freccia o il volume e si ripete, come un telecomando vero.',
      ],
    },
  },
  {
    version: '1.0.692',
    date: '2026-11-08',
    notes: {
      en: [
        'Device details: tap the arrow on a row for status, readings, consumables, timer.',
        'The full-screen remote no longer sits under the notch or the home indicator.',
        'Removed the "assumed" label from the TV row.',
        'Device details: a large main control and a History tab with 24 h, 7 d, 30 d charts.',
        'Remote: coloured A–D keys, and the sheet no longer runs under the status bar.',
        'The stove shows its on/off switch again, next to the timed run.',
        'Heaters now have a flame icon.',
        'TV remote: a Sources key picks a declared channel or input.',
      ],
      it: [
        'Dettagli: tocca la freccia sulla riga per stato, letture, consumabili, timer.',
        'Il telecomando a schermo intero non finisce più sotto il notch o l’indicatore home.',
        'Rimossa l’etichetta «presunto» dalla riga della TV.',
        'Dettagli: comando grande e scheda Storico con grafici a 24 h, 7 g, 30 g.',
        'Telecomando: tasti A–D colorati, e il pannello non finisce più sotto la barra di stato.',
        'La stufa mostra di nuovo l’interruttore, accanto al timer di accensione.',
        'I riscaldatori hanno ora l’icona della fiamma.',
        'Telecomando TV: un tasto Sorgenti sceglie un canale o un input dichiarato.',
      ],
    },
  },
  {
    version: '1.0.691',
    date: '2026-11-08',
    notes: {
      en: [
        'Timed run: while running, Stop, the time left and Restart sit in one group.',
        'System-event rules: choose when they send (start, resolve, scheduled summary) in Notification.',
        'Fixed a raw English hint under Schedule in the rule editor.',
      ],
      it: [
        'Avvio a tempo: durante l’esecuzione Ferma, tempo residuo e Riavvia sono in un unico gruppo.',
        'Regole di sistema: scegli quando inviano (inizio, risoluzione, riepilogo) in Notifica.',
        'Corretto un suggerimento in inglese sotto Programmazione nell’editor delle regole.',
      ],
    },
  },
  {
    version: '1.0.690',
    date: '2026-11-08',
    notes: {
      en: ["Stoves now show the one-tap timed run in the camera's accessories."],
      it: ['Le stufe mostrano ora l’avvio a tempo con un tocco negli accessori della camera.'],
    },
  },
  {
    version: '1.0.689',
    date: '2026-11-07',
    notes: {
      en: ['Heaters and fountains: one-tap timed run, with the time left and cancel.'],
      it: ['Stufe e fontane: avvio a tempo con un tocco, con tempo residuo e annulla.'],
    },
  },
  {
    version: '1.0.688',
    date: '2026-11-07',
    notes: {
      en: ['Camera cards: PiP and devices are now clear glass buttons; device icons removed.'],
      it: ['Card camere: PiP e dispositivi sono pulsanti glass chiari; icone dispositivi rimosse.'],
    },
  },
  {
    version: '1.0.687',
    date: '2026-11-07',
    notes: {
      en: ['Notification rules with several delivery moments show correctly.'],
      it: ['Le regole con più momenti di invio si vedono correttamente.'],
    },
  },
  {
    version: '1.0.686',
    date: '2026-11-07',
    notes: {
      en: ['Pinch-zoom no longer snaps back or gets stuck.'],
      it: ['Il pinch-zoom non torna più indietro e non si blocca.'],
    },
  },
  {
    version: '1.0.685',
    date: '2026-11-06',
    notes: {
      en: ['The Alexa and Home Assistant notification targets let you pick their connection again.'],
      it: ['I target Alexa e Home Assistant tornano a permettere di scegliere la connessione.'],
    },
  },
  {
    version: '1.0.684',
    date: '2026-11-05',
    notes: {
      en: [
        'Opening the app after hours away connects right away, without errors.',
        'Two browser tabs no longer sign each other out.',
      ],
      it: [
        "Aprendo l'app dopo ore si connette subito, senza errori.",
        'Due schede del browser non si disconnettono più a vicenda.',
      ],
    },
  },
  {
    version: '1.0.683',
    date: '2026-11-04',
    notes: {
      en: [
        'Clips retry before showing an error.',
        'The timeline shows a single error message.',
      ],
      it: [
        'Le clip riprovano prima di mostrare un errore.',
        'La timeline mostra un solo messaggio di errore.',
      ],
    },
  },
  {
    version: '1.0.682',
    date: '2026-11-04',
    notes: {
      en: ['The TV remote now opens full screen, with the layout saved in the admin.'],
      it: ["Il telecomando della TV ora si apre a schermo intero, con il layout salvato nell'admin."],
    },
  },
  {
    version: '1.0.681',
    date: '2026-11-03',
    notes: {
      en: [
        'New remote control for your TV, on the camera and device pages.',
        'Every remote key now shows its icon, named in your language.',
        'Thumbnails that fail to load are now reported to the hub for diagnosis.',
      ],
      it: [
        'Nuovo telecomando per la TV, nelle pagine di camere e dispositivi.',
        'Ogni tasto del telecomando mostra ora la sua icona, con nome nella tua lingua.',
        "Le anteprime che non si caricano vengono ora segnalate all'hub per la diagnosi.",
      ],
    },
  },
  {
    version: '1.0.680',
    date: '2026-11-03',
    notes: {
      en: ['No more "palette unreadable" notice while the app connects.'],
      it: ['Niente più avviso "tavolozza illeggibile" mentre l\'app si connette.'],
    },
  },
  {
    version: '1.0.679',
    date: '2026-11-03',
    notes: {
      en: [
        'The app no longer crashes on launch after the 1.0.678 update.',
        'A drawing error now shows its message and is sent to the hub on the next connect.',
      ],
      it: [
        "L'app non si blocca più all'avvio dopo l'aggiornamento 1.0.678.",
        "Un errore di disegno mostra il messaggio e viene inviato all'hub alla prossima connessione.",
      ],
    },
  },
  {
    version: '1.0.678',
    date: '2026-11-02',
    notes: {
      en: [
        'The app no longer flickers or freezes while it reconnects after an expired session.',
        'App updates download in Activity, with a Restart now button instead of a dialog.',
        'A centered card shows the server the app is connecting to on first launch.',
        'A sensor rule can choose not to wake a sleeping battery camera.',
      ],
      it: [
        "L'app non lampeggia né si blocca più mentre si ricollega dopo una sessione scaduta.",
        'Gli aggiornamenti si scaricano in Attività, con Riavvia ora al posto del dialogo.',
        "Al primo avvio una scheda centrale mostra il server a cui l'app si sta collegando.",
        'Una regola sensore può scegliere di non svegliare una telecamera a batteria.',
      ],
    },
  },
  {
    version: '1.0.677',
    date: '2026-11-01',
    notes: {
      en: ['Library Timeline fills the page; stills sit in a strip or a resizable side column.'],
      it: ['La Timeline della Libreria occupa la pagina; i fotogrammi in una striscia o colonna.'],
    },
  },
  {
    version: '1.0.676',
    date: '2026-11-01',
    notes: {
      en: ['Reopening the app after a long pause no longer leaves cameras and events empty.'],
      it: ["Riaprendo l'app dopo una lunga pausa, telecamere ed eventi non restano più vuoti."],
    },
  },
  {
    version: '1.0.675',
    date: '2026-11-01',
    notes: {
      en: ['The app opens at once with your saved session and renews it in the background.'],
      it: ["L'app si apre subito con la sessione salvata e la rinnova in background."],
    },
  },
  {
    version: '1.0.674',
    date: '2026-11-01',
    notes: {
      en: [
        'Library: new Timeline with the events of every camera on one timeline.',
        'Copy link on a track offers the app link or the public link.',
        'The app responds sooner after a cold start.',
      ],
      it: [
        'Libreria: nuova Timeline con gli eventi di tutte le camere su una sola linea.',
        'Copia link su una traccia offre il link app o il link pubblico.',
        "L'app risponde prima dopo un avvio a freddo.",
      ],
    },
  },
  {
    version: '1.0.673',
    date: '2026-10-31',
    notes: {
      en: [
        'Track detail: the image no longer blocks scrolling; pinch still zooms.',
        'Track detail: Share image removed — Download does the same.',
      ],
      it: [
        "Dettaglio traccia: l'immagine non blocca più lo scorrimento; il pinch zooma ancora.",
        "Dettaglio traccia: rimosso Condividi immagine — Scarica fa lo stesso.",
      ],
    },
  },
  {
    version: '1.0.672',
    date: '2026-10-31',
    notes: {
      en: ['New notification targets: pick the account, then the device from a list.'],
      it: ["Nuovi target di notifica: scegli l'account, poi il dispositivo da un elenco."],
    },
  },
  {
    version: '1.0.671',
    date: '2026-10-31',
    notes: {
      en: ['Hold an event to download its clip, snapshot or keyframe.'],
      it: ["Tieni premuto un evento per scaricarne clip, snapshot o keyframe."],
    },
  },
  {
    version: '1.0.670',
    date: '2026-10-30',
    notes: {
      en: ['Download an event from its card: a clip with pre and post time, or a snapshot.'],
      it: ['Scarica un evento dalla sua card: clip con pre e post, oppure snapshot.'],
    },
  },
  {
    version: '1.0.669',
    date: '2026-10-30',
    notes: {
      en: ['Far fewer diagnostic logs are sent to the hub.'],
      it: ['Molti meno log diagnostici inviati all\'hub.'],
    },
  },
  {
    version: '1.0.668',
    date: '2026-10-29',
    notes: {
      en: ['A track shows the name of the node it ran on.'],
      it: ['La traccia mostra il nome del nodo su cui è stata elaborata.'],
    },
  },
  {
    version: '1.0.667',
    date: '2026-10-29',
    notes: {
      en: ['The timeline hours line up with the playback position again.'],
      it: ['Gli orari della timeline tornano allineati alla posizione di riproduzione.'],
    },
  },
  {
    version: '1.0.666',
    date: '2026-10-29',
    notes: {
      en: ['Timeline cards sit at their real time again on busy hours.'],
      it: ['Le card della timeline tornano all\'orario reale nelle ore piene.'],
    },
  },
  {
    version: '1.0.665',
    date: '2026-10-28',
    notes: {
      en: ['A notification rule can ask you to confirm whether a detection was right'],
      it: ['Una regola di notifica può chiederti se una rilevazione era giusta'],
    },
  },
  {
    version: '1.0.664',
    date: '2026-10-28',
    notes: {
      en: ['Battery, power, signal and sensor values read the new field names from the hub'],
      it: ['Batteria, potenza, segnale e sensori leggono i nuovi nomi dei campi dall\'hub'],
    },
  },
  {
    version: '1.0.663',
    date: '2026-10-28',
    notes: {
      en: [
        'Events embed: no face marker, short tile age, text in your language',
        'Events embed: track detail and labels follow the language',
      ],
      it: [
        'Embed eventi: niente segno volto, età breve sulle tessere, testi nella tua lingua',
        'Embed eventi: dettaglio traccia ed etichette nella lingua scelta',
      ],
    },
  },
  {
    version: '1.0.662',
    date: '2026-10-28',
    notes: {
      en: [
        'Events embed: tighter grid, names fit the tile, time on the picture corner',
        'Events share link carries the same tile settings as the Events page',
        'Events embed: a track detail page Home Assistant opens on tap',
      ],
      it: [
        "Embed eventi: griglia più compatta, nomi adattati, orario nell'angolo dell'immagine",
        'Il link di condivisione eventi usa le stesse impostazioni delle tessere della pagina Eventi',
        'Embed eventi: pagina di dettaglio traccia che Home Assistant apre al tocco',
      ],
    },
  },
  {
    version: '1.0.661',
    date: '2026-10-26',
    notes: {
      en: [
        'Detection colours follow the palette chosen on your hub',
      ],
      it: [
        "I colori dei rilevamenti seguono la palette scelta sull'hub",
      ],
    },
  },
  {
    version: '1.0.660',
    date: '2026-10-25',
    notes: {
      en: [
        'Timeline places events at the right hour on daylight-saving days',
        'Tank alerts removed: consumables now arrive as one alert and summary',
      ],
      it: [
        "La timeline mette gli eventi all'ora giusta nei giorni del cambio d'ora",
        'Avvisi serbatoio rimossi: i consumabili arrivano in un avviso e nel riepilogo',
      ],
    },
  },
  {
    version: '1.0.659',
    date: '2026-10-24',
    notes: {
      en: [
        'Cameras open in your saved order, without reshuffling',
        'Camera snapshots start loading sooner',
        'Training data loads page by page, even with hundreds of frames',
      ],
      it: [
        "Le camere si aprono nell'ordine salvato, senza riordinarsi",
        'Gli snapshot delle camere iniziano a caricare prima',
        'I dati di training caricano a pagine, anche con centinaia di frame',
      ],
    },
  },
  {
    version: '1.0.658',
    date: '2026-10-24',
    notes: {
      en: [
        'Library sections follow the features your account was granted',
        'Track details show where a track was detected (admins)',
      ],
      it: [
        'Le sezioni della Libreria seguono le funzioni concesse al tuo account',
        'Il dettaglio traccia mostra dove è stata rilevata (admin)',
      ],
    },
  },
  {
    version: '1.0.657',
    date: '2026-10-23',
    notes: {
      en: [
        'Library filters are remembered on this device, per section',
        'People and Plates open sorted by confidence',
        'Face detail: the full picture with the face boxed, and a link to the event',
        'Face detail: delete an unassigned face',
      ],
      it: [
        'I filtri della Libreria restano salvati su questo dispositivo, per sezione',
        'Persone e Targhe si aprono ordinate per confidenza',
        'Dettaglio volto: immagine intera col volto evidenziato e link all\'evento',
        'Dettaglio volto: elimina un volto non assegnato',
      ],
    },
  },
  {
    version: '1.0.656',
    date: '2026-10-23',
    notes: {
      en: ['Fullscreen: a PTZ button opens pan, tilt, zoom and presets over the video'],
      it: ['Schermo intero: un pulsante PTZ apre movimento, zoom e preset sul video'],
    },
  },
  {
    version: '1.0.655',
    date: '2026-10-23',
    notes: {
      en: [
        'Live view: buttons on the video always keep their background',
        'Camera header icons follow the app theme',
      ],
      it: [
        'Live: i pulsanti sul video mantengono sempre lo sfondo',
        'Icone dell\'header camera seguono il tema dell\'app',
      ],
    },
  },
  {
    version: '1.0.654',
    date: '2026-10-23',
    notes: {
      en: [
        'One eye menu across the Library, with titled sections and smaller text',
        'Library sections pick a day with the timeline calendar',
        'Hub connection shown once, as a floating pill, only when it lasts',
      ],
      it: [
        'Un solo menu occhio in Libreria, con sezioni titolate e testo più piccolo',
        'Le sezioni della Libreria scelgono il giorno col calendario della timeline',
        'Connessione all\'hub mostrata una volta sola, in una pillola, se dura',
      ],
    },
  },
  {
    version: '1.0.653',
    date: '2026-10-23',
    notes: {
      en: ['Events Display menu: smaller labels, long ones wrap instead of being cut'],
      it: ['Menu Aspetto di Eventi: testi più piccoli, quelli lunghi vanno a capo'],
    },
  },
  {
    version: '1.0.652',
    date: '2026-10-23',
    notes: {
      en: [
        'Notifications: glass layout, Alarm is now its own section',
        'Faces and Plates: one tile style; the eye menu shows date and camera',
        'Floating window: the play button stops spinning once live plays',
        'Share links and Home Assistant cards carry every builder option',
        'No importance order anywhere: events are always newest first',
        'Events filters: no page title, rows at the Library\'s size',
      ],
      it: [
        'Notifiche: layout glass, Allarme è ora una sezione a sé',
        'Volti e Targhe: un solo stile di tile; l\'occhio mostra data e camera',
        'Finestra mobile: il tasto play smette di girare quando parte la live',
        'Link di condivisione e card Home Assistant portano ogni opzione',
        'Nessun ordine per importanza: eventi sempre dai più recenti',
        'Filtri Eventi: niente titolo, righe alla misura della Libreria',
      ],
    },
  },
  {
    version: '1.0.651',
    date: '2026-10-23',
    notes: {
      en: [
        'Landscape: the header compacts to fit, no menu, no rotation',
        'Faces: time in the corner like Events; shorter rows without info',
        'Events: always newest first, sort button removed',
      ],
      it: [
        'Landscape: l\'header si compatta, niente menu né rotazione',
        'Volti: orario nell\'angolo come in Eventi; righe più basse senza info',
        'Eventi: sempre dai più recenti, rimosso il pulsante ordina',
      ],
    },
  },
  {
    version: '1.0.650',
    date: '2026-10-23',
    notes: {
      en: [
        'Landscape: timeline over or beside the stream; controls stay 10 s',
        'Rules: motion without a subject and devices needing attention',
      ],
      it: [
        'Landscape: timeline sopra o accanto allo stream; controlli 10 s',
        'Regole: movimento senza soggetto e dispositivi da sistemare',
      ],
    },
  },
  {
    version: '1.0.649',
    date: '2026-10-22',
    notes: {
      en: [
        'Library tiles show camera and time on their own lines; long-press starts selection.',
        'Section selector slides a glass indicator; connection status floats as a glass overlay.',
      ],
      it: [
        'Libreria: camera e ora su righe separate; tieni premuto per selezionare.',
        'Il selettore di sezione scorre con un indicatore glass; la connessione è un overlay glass.',
      ],
    },
  },
  {
    version: '1.0.648',
    date: '2026-10-22',
    notes: {
      en: [
        'Notification rules: paired system events are one choice; a rule that breaks is announced.',
        'People: readable menus, two-row cards, Status filter fixed; pages refresh on return.',
      ],
      it: [
        'Regole: gli eventi di sistema in coppia sono una scelta; avviso se una regola si rompe.',
        'Persone: menu leggibili, schede su due righe, filtro Stato; pagine aggiornate al ritorno.',
      ],
    },
  },
  {
    version: '1.0.647',
    date: '2026-10-22',
    notes: {
      en: [
        'Double tap the player: fills the screen, double tap again to see it all.',
        "Notification rules can draw the subject's path on the picture.",
      ],
      it: [
        'Doppio tocco sul player: riempie lo schermo, di nuovo per vederlo tutto.',
        'Le regole di notifica possono disegnare il percorso del soggetto sull\'immagine.',
      ],
    },
  },
  {
    version: '1.0.646',
    date: '2026-10-22',
    notes: {
      en: ['Library: faces use square tiles, like Events.'],
      it: ['Libreria: i volti usano riquadri quadrati, come gli Eventi.'],
    },
  },
  {
    version: '1.0.645',
    date: '2026-10-22',
    notes: {
      en: [
        'Rule editor: one picture choice — scene with boxes, crop or clean scene.',
        'Rules triggered by a zone can draw that zone on the picture.',
        'Alarm status shows inputs bypassed until disarm.',
        'Events: the day count appears once, under the filters.',
      ],
      it: [
        'Editor regole: una sola scelta di immagine — scena con box, crop o scena pulita.',
        'Le regole che scattano su una zona possono disegnarla sull\'immagine.',
        'Lo stato dell\'allarme mostra gli ingressi esclusi fino al disinserimento.',
        'Eventi: il conteggio del giorno compare una volta sola, sotto i filtri.',
      ],
    },
  },
  {
    version: '1.0.644',
    date: '2026-10-22',
    notes: {
      en: [
        'Library: filters, sort, menu and add on one row above the grid.',
        'People, Plates, Media and Retrain share one 16:9 tile and grid.',
        'Menus, popovers and tooltips use the glass surface everywhere.',
        'Same side margins, empty states and section labels across the app.',
        'Logs and track detail open as sheets.',
      ],
      it: [
        'Libreria: filtri, ordinamento, menu e aggiungi su una riga sopra la griglia.',
        'Persone, Targhe, Media e Riaddestra usano la stessa card 16:9.',
        'Menu, popover e tooltip usano ovunque la superficie in vetro.',
        'Stessi margini, stati vuoti ed etichette di sezione in tutta l\'app.',
        'Log e dettaglio della traccia si aprono come sheet.',
      ],
    },
  },
  {
    version: '1.0.643',
    date: '2026-10-21',
    notes: {
      en: [
        'Settings split into This device and your Account on each server.',
        'Account settings sync on their own across your devices.',
        'Copy your account settings from another server in one tap.',
        'New Tokens section: create, extend and revoke your access tokens.',
        'Sharing a grid or events creates a token, or reuses one you have.',
      ],
      it: [
        'Impostazioni divise in Questo dispositivo e il tuo Account per server.',
        'Le impostazioni dell\'account si sincronizzano da sole tra i dispositivi.',
        'Copia le impostazioni dell\'account da un altro server con un tocco.',
        'Nuova sezione Token: crea, estendi e revoca i tuoi token di accesso.',
        'Condividere grid o eventi crea un token, o ne riusa uno esistente.',
      ],
    },
  },
  {
    version: '1.0.642',
    date: '2026-10-21',
    notes: {
      en: [
        'Dialogs and text fields stay above the keyboard, on iOS and Android.',
        'Grids, favourites and camera settings now belong to one server.',
        'One filter bar across Events, Media, People, Plates and Retrain.',
        'People and Plates: one labelled main action, the rest in the ⋯ menu.',
      ],
      it: [
        'Dialog e campi di testo restano sopra la tastiera, su iOS e Android.',
        'Grid, preferiti e impostazioni camera ora appartengono a un server.',
        'Una sola barra filtri in Eventi, Media, Persone, Targhe e Retrain.',
        'Persone e Targhe: un\'azione principale con etichetta, il resto nel menu ⋯.',
      ],
    },
  },
  {
    version: '1.0.641',
    date: '2026-10-21',
    notes: {
      en: [
        'Camera view header is taller; camera switch moved to the right.',
        'Timeline legend is now in the camera settings panel.',
        'Timeline audio bar shows the peak level continuously again.',
        'Dishwashers show as the main control of their device.',
      ],
      it: [
        'Intestazione della camera più alta; cambio camera spostato a destra.',
        'La legenda della timeline ora è nel pannello impostazioni camera.',
        'La barra audio della timeline mostra di nuovo il picco in continuo.',
        'Le lavastoviglie compaiono come controllo principale del dispositivo.',
      ],
    },
  },
  {
    version: '1.0.640',
    date: '2026-10-19',
    notes: {
      en: ['Cameras filter menu shows only the active set (Detections), not Recent events.'],
      it: ['Menu filtro Camere: solo lo stato attivo (Rilevamenti), senza Eventi recenti.'],
    },
  },
  {
    version: '1.0.639',
    date: '2026-10-19',
    notes: {
      en: [
        'Cameras reel filter label matches the strip; readout picker sheet with more sensors.',
      ],
      it: [
        'Etichetta filtro reel allineata al nastro; foglio valori overlay con più sensori.',
      ],
    },
  },
  {
    version: '1.0.638',
    date: '2026-10-19',
    notes: {
      en: ['Smaller Recent reel tiles, corner time, unified label modes.'],
      it: ['Sequenza Recent più compatta, ora in angolo, etichette unificate.'],
    },
  },
  {
    version: '1.0.637',
    date: '2026-10-19',
    notes: {
      en: ['Fix: the app no longer crashes on yesterday’s event times.'],
      it: ['Correzione: l’app non si chiude più sugli orari degli eventi di ieri.'],
    },
  },
  {
    version: '1.0.636',
    date: '2026-10-18',
    notes: {
      en: ['Player toolbar: smaller glass groups — nav, date, and actions.'],
      it: ['Toolbar player: gruppi glass più piccoli — nav, data e azioni.'],
    },
  },
  {
    version: '1.0.635',
    date: '2026-10-18',
    notes: {
      en: ['Player toolbar: one glass header size for back, date and actions.'],
      it: ['Toolbar player: un solo glass da 40 per indietro, data e azioni.'],
    },
  },
  {
    version: '1.0.634',
    date: '2026-10-18',
    notes: {
      en: ['Cameras menu: labels on the left, round icons on the right.'],
      it: ['Menu Camere: etichette a sinistra, icone tonde a destra.'],
    },
  },
  {
    version: '1.0.633',
    date: '2026-10-18',
    notes: {
      en: [
        'Timeline tools are one smaller bar, split between filters, zoom and clips.',
        'The Cameras button stays put when its menu opens, labels included.',
      ],
      it: [
        'I tool della timeline sono una barra più piccola, con spazi tra i gruppi.',
        'Il pulsante Camere resta fermo all’apertura, etichette comprese.',
      ],
    },
  },
  {
    version: '1.0.632',
    date: '2026-10-18',
    notes: {
      en: [
        'Timeline tools sit in one glass bar at the top of the card band.',
        'Cameras menu opens as a compact vertical glass bar.',
        'Clip mode shows one centred 16:9 preview, not a carousel.',
      ],
      it: [
        'I tool della timeline sono in una barra glass in alto sulla fascia card.',
        'Il menu Camere si apre come barra glass verticale compatta.',
        'In modalità clip una sola anteprima 16:9 centrata, non un carosello.',
      ],
    },
  },
  {
    version: '1.0.631',
    date: '2026-10-18',
    notes: {
      en: ['Fix: the app crashed right after launch.'],
      it: ["Correzione: l'app si chiudeva subito dopo l'avvio."],
    },
  },
  {
    version: '1.0.630',
    date: '2026-10-18',
    notes: {
      en: [
        'Event tile labels now read clearly, with the tab bar look.',
        'Tiles from another day say Yesterday, the weekday, or the date.',
        'Drag a sheet down to close it; the backdrop fades with it.',
        'Sheets: the dim backdrop fades in place, it no longer slides.',
      ],
      it: [
        'Le etichette delle tessere Eventi si leggono meglio, come la barra.',
        'Le tessere di altri giorni dicono Ieri, il giorno o la data.',
        'Trascina una scheda verso il basso per chiuderla.',
        'Schede: lo sfondo scuro sfuma sul posto, non scorre più.',
      ],
    },
  },
  {
    version: '1.0.629',
    date: '2026-10-18',
    notes: {
      en: [
        'Events scrolls smoothly: tile chips are light, no glass per tile.',
        'The tile corner shows the event time instead of the duration.',
        'The ? on a face opens the assign sheet directly.',
      ],
      it: [
        'Eventi scorre fluido: i chip delle tessere sono leggeri.',
        "L'angolo della tessera mostra l'ora dell'evento, non la durata.",
        'Il ? su un volto apre subito la scheda di assegnazione.',
      ],
    },
  },
  {
    version: '1.0.628',
    date: '2026-10-18',
    notes: {
      en: [
        'Events runs full page: the grid scrolls under the tab bar.',
        'The Retrain toolbar is glass, like the other bars.',
        'Grid wall: a back button that fades out and returns on touch.',
      ],
      it: [
        'Eventi a pagina intera: la griglia scorre sotto la barra.',
        'La barra di Retrain è in vetro, come le altre barre.',
        'Muro griglia: pulsante indietro che sfuma e torna al tocco.',
      ],
    },
  },
  {
    version: '1.0.627',
    date: '2026-10-18',
    notes: {
      en: [
        'Events: a native square-tile gallery with day headers, no web view.',
        'Events display menu: optional camera, time and zone under each tile.',
        'The Recent strip on Cameras is native too, with the same live updates.',
      ],
      it: [
        'Eventi: galleria nativa a tessere quadrate con intestazioni per giorno.',
        'Menu Visualizza: camera, ora e zona opzionali sotto ogni tessera.',
        'Anche Recenti in Telecamere è nativa, con gli stessi aggiornamenti.',
      ],
    },
  },
  {
    version: '1.0.626',
    date: '2026-10-18',
    notes: {
      en: [
        'Library: new Plates page to review, correct and assign plate reads.',
        'The app language now reaches the hub on every request.',
        'The Activity list is as tall as its rows.',
        'The account menu rows share one layout, with tighter spacing.',
      ],
      it: [
        'Libreria: nuova pagina Targhe per rivedere, correggere e assegnare le letture.',
        'La lingua dell\'app ora arriva all\'hub a ogni richiesta.',
        'La lista Attività è alta quanto le sue righe.',
        'Le righe del menu account hanno un solo layout, con spaziature ridotte.',
      ],
    },
  },
  {
    version: '1.0.625',
    date: '2026-10-18',
    notes: {
      en: [
        'Activity now queues long actions and shows their progress.',
        'The Activity icon appears only when it has something to show.',
        'The account menu fits its content.',
        'People: header actions, no more banners pushing the page.',
      ],
      it: [
        'Attività mette in coda le azioni lunghe e ne mostra l\'avanzamento.',
        'L\'icona Attività compare solo quando c\'è qualcosa da mostrare.',
        'Il menu account si adatta al contenuto.',
        'Persone: azioni nell\'header, niente più banner che spostano la pagina.',
      ],
    },
  },
  {
    version: '1.0.624',
    date: '2026-10-17',
    notes: {
      en: ['Smoother animations everywhere.', 'Glass buttons merge and menus open from their button.', 'Wall tiles get glass controls.'],
      it: ['Animazioni più fluide ovunque.', 'I tasti glass si fondono e i menu si aprono dal tasto.', 'I riquadri della parete hanno controlli glass.'],
    },
  },
  {
    version: '1.0.623',
    date: '2026-10-17',
    notes: {
      en: [
        'Settings opens again from the account menu.',
        'Every tab scrolls under the glass bar; the last item clears it.',
        'Glass buttons spring under your finger.',
        'The tab bar is darker and its highlight slides between tabs.',
        'One header on every screen: glass back and action buttons.',
      ],
      it: [
        'Le Impostazioni si aprono di nuovo dal menu account.',
        'Ogni scheda scorre sotto la barra di vetro; l\'ultimo elemento resta libero.',
        'I pulsanti di vetro rispondono con una molla al tocco.',
        'La barra delle schede è più scura e l\'evidenza scivola tra le schede.',
        'Un\'unica intestazione su ogni schermata: indietro e azioni di vetro.',
      ],
    },
  },
  {
    version: '1.0.622',
    date: '2026-10-17',
    notes: {
      en: ['Timeline photos are captioned with the name, plate or sound they carry.'],
      it: ['Le foto della timeline mostrano nome, targa o suono che riconoscono.'],
    },
  },
  {
    version: '1.0.621',
    date: '2026-10-17',
    notes: {
      en: ['Timeline: a group card now covers all its events, so a tap stays in it.'],
      it: ['Timeline: la scheda di un gruppo copre tutti i suoi eventi, il tocco resta lì.'],
    },
  },
  {
    version: '1.0.620',
    date: '2026-10-17',
    notes: {
      en: [
        'Zone button: tap it again to cancel drawing or clear the zone.',
        'Zone Cancel / Confirm are two separate pills over the video.',
        'The playing event no longer lights up or scrolls the photo row.',
        'Back and camera switch are one glass capsule in the top bar.',
        'Bottom timeline pills are 20% smaller.',
      ],
      it: [
        'Pulsante zona: tocca di nuovo per annullare il disegno o togliere la zona.',
        'Annulla / Conferma zona sono due pillole separate sul video.',
        'L\'evento in riproduzione non illumina né scorre più la riga foto.',
        'Indietro e cambio camera sono una capsula di vetro nella barra in alto.',
        'Le pillole in basso della timeline sono più piccole del 20%.',
      ],
    },
  },
  {
    version: '1.0.619',
    date: '2026-10-17',
    notes: {
      en: [
        'Timeline: each group is its gallery panel, photos 20% larger.',
        'Tapping a photo seeks 2 s before the event; the playing one lights up.',
        'At most 6 events per group.',
        'Liquid Glass: a floating tab bar and glass controls over the video.',
        'Timeline tools float as glass pills: filters, zone, range, clip mode.',
        'The camera switch moved to the top bar; pick the day by tapping the date.',
      ],
      it: [
        'Timeline: ogni gruppo è il suo pannello galleria, foto più grandi del 20%.',
        'Toccando una foto si va 2 s prima dell\'evento; quella in riproduzione si illumina.',
        'Al massimo 6 eventi per gruppo.',
        'Liquid Glass: barra delle schede flottante e controlli in vetro sul video.',
        'Gli strumenti della timeline sono pillole di vetro: filtri, zona, intervallo, clip.',
        'Il cambio camera passa nella barra in alto; il giorno si sceglie dalla data.',
      ],
    },
  },
  {
    version: '1.0.618',
    date: '2026-10-17',
    notes: {
      en: [
        'People: "Recompute suggestions" now covers the whole archive, with progress.',
        'Timeline: plain tool icons, the Zone icon lights up, a dot marks the time.',
        'Timeline: cluster arrows and "1/3" are clearer; paging keeps the image size.',
        'Zone drawing: hint and shape chips no longer overlap.',
      ],
      it: [
        'Persone: "Ricalcola i suggerimenti" copre tutto l\'archivio, con avanzamento.',
        'Timeline: icone semplici, Zona si accende, un punto segna l\'ora.',
        'Timeline: frecce e "1/3" dei gruppi piu chiare; la foto resta della stessa misura.',
        'Disegno zona: suggerimento e forme non si sovrappongono.',
      ],
    },
  },
  {
    version: '1.0.617',
    date: '2026-10-17',
    notes: {
      en: [
        'Timeline: event cards no longer overflow above the top line.',
        'Timeline tools are docked in a labelled bar under the list.',
        'New setting: show event clusters as a carousel. Bigger thumbnails.',
      ],
      it: [
        'Timeline: le card degli eventi non salgono più sopra la linea in alto.',
        'Gli strumenti della timeline sono in una barra con etichette sotto la lista.',
        'Nuova opzione: cluster di eventi come carosello. Miniature più grandi.',
      ],
    },
  },
  {
    version: '1.0.616',
    date: '2026-10-17',
    notes: {
      en: [
        'REC menu: Export, Snapshot and Delete now fit the selector.',
        'The Activity panel opens like the account menu, at half height.',
        'Library: the Review tab is now called People.',
        'Adding a device certificate: the password field has a show / hide eye.',
        'People: best suggestions first across all faces; grid steady.',
      ],
      it: [
        'Menu REC: Export, Snapshot ed Elimina ora stanno nel selettore.',
        'Il pannello Attività si apre come il menu account, a mezza altezza.',
        'Libreria: la scheda Revisione ora si chiama Persone.',
        'Certificato del dispositivo: il campo password ha l’occhio mostra / nascondi.',
        'Persone: prima i suggerimenti migliori su tutti i volti.',
      ],
    },
  },
  {
    version: '1.0.615',
    date: '2026-10-17',
    notes: {
      en: [
        'New Activity panel: exports and snapshots with progress, download and share.',
        'Account menu with your servers; the REC button opens snapshot, export and delete.',
        'Cleaner timeline lanes, smaller overlays, and the hub name instead of its address.',
        'Signing out elsewhere now returns this app to the sign-in screen.',
      ],
      it: [
        'Nuovo pannello Attività: export e snapshot con progresso, download e condivisione.',
        'Menu account con i tuoi server; il pulsante REC apre snapshot, export ed elimina.',
        "Timeline più pulita, overlay più piccoli e il nome dell'hub al posto dell'indirizzo.",
        "Uscire da un altro dispositivo ora riporta quest'app alla schermata di accesso.",
      ],
    },
  },
  {
    version: '1.0.614',
    date: '2026-10-16',
    notes: {
      en: [
        'At home the app uses the hub secure address when your phone trusts its certificate.',
        'Disconnecting this device now returns to sign-in, and re-linking says why it failed.',
      ],
      it: [
        "A casa l'app usa l'indirizzo sicuro dell'hub se il telefono si fida del certificato.",
        "Disconnettere il dispositivo riporta all'accesso e il ricollegamento ne spiega il motivo.",
      ],
    },
  },
  {
    version: '1.0.613',
    date: '2026-10-16',
    notes: {
      en: ['Single sign-on and passkey sign-in now open the hub flow made for the app.'],
      it: ["L'accesso con SSO e passkey ora apre il percorso dell'hub pensato per l'app."],
    },
  },
  {
    version: '1.0.612',
    date: '2026-10-16',
    notes: {
      en: ['The sign-in screen stays clear of the status bar with the keyboard open.'],
      it: ['La schermata di accesso non finisce sotto la barra di stato con la tastiera aperta.'],
    },
  },
  {
    version: '1.0.611',
    date: '2026-10-16',
    notes: {
      en: ["Certificate details now read the hub's certificates."],
      it: ['I dettagli del certificato ora leggono i certificati dell\'hub.'],
    },
  },
  {
    version: '1.0.610',
    date: '2026-10-16',
    notes: {
      en: ['Pairing a phone switches it to its certificate at once.'],
      it: ['Associare un telefono lo passa subito al suo certificato.'],
    },
  },
  {
    version: '1.0.609',
    date: '2026-10-16',
    notes: {
      en: ['Certificate details on the phone.'],
      it: ['Dettagli del certificato sul telefono.'],
    },
  },
  {
    version: '1.0.608',
    date: '2026-10-16',
    notes: {
      en: ['Fixed: the app closed right after opening in 1.0.607.'],
      it: ["Corretto: l'app si chiudeva appena aperta nella 1.0.607."],
    },
  },
  {
    version: '1.0.607',
    date: '2026-10-16',
    notes: {
      en: [
        'Stay signed in on this device with a certificate; revoke it any time.',
        'Sign in with every hub method: password, SSO and passkeys.',
      ],
      it: [
        'Resta collegato su questo dispositivo con un certificato, revocabile.',
        "Accedi con tutti i metodi dell'hub: password, SSO e passkey.",
      ],
    },
  },
  {
    version: '1.0.606',
    date: '2026-10-15',
    notes: {
      en: ['Icon picker: every icon, by category, searchable.'],
      it: ['Selettore icone: tutte le icone, per categoria, con ricerca.'],
    },
  },
  {
    version: '1.0.605',
    date: '2026-10-15',
    notes: {
      en: ['Training editor: drawing, moving and resizing boxes now work on phones.'],
      it: ['Editor addestramento: ora si disegnano, spostano e ridimensionano riquadri sul telefono.'],
    },
  },
  {
    version: '1.0.604',
    date: '2026-10-14',
    notes: {
      en: ['Training editor: class picker like the rest of the app, original class shown.'],
      it: ['Editor addestramento: selettore classi come nel resto dell\'app, classe originale visibile.'],
    },
  },
  {
    version: '1.0.603',
    date: '2026-10-14',
    notes: {
      en: ['Training frames can now be reviewed and corrected from the app.'],
      it: ['I frame di addestramento si possono rivedere e correggere dall\'app.'],
    },
  },
  {
    version: '1.0.602',
    date: '2026-10-14',
    notes: {
      en: ['Storage alert variables now have readable names in the notification editor.'],
      it: ['Le variabili degli avvisi di archiviazione hanno nomi leggibili nell\'editor notifiche.'],
    },
  },
  {
    version: '1.0.601',
    date: '2026-10-14',
    notes: {
      en: [
        'The small overlay size is now much smaller.',
        'The device information overlay is off by default on new installs.',
      ],
      it: [
        'La dimensione overlay piccola ora è molto più piccola.',
        'L\'overlay informazioni dispositivo è spento di default sulle nuove installazioni.',
      ],
    },
  },
  {
    version: '1.0.600',
    date: '2026-10-14',
    notes: {
      en: [
        'Stream stats now sit where you put them, on iPhone too.',
        'New overlay size setting (small, medium, large) for every read-out.',
        'New Live viewers overlay: how many people watch a camera now (needs a hub update).',
      ],
      it: [
        'Le statistiche stream stanno dove le metti, anche su iPhone.',
        'Nuova dimensione overlay (piccola, media, grande) per ogni informazione.',
        'Nuovo overlay Spettatori: quante persone guardano ora (serve aggiornare l\'hub).',
      ],
    },
  },
  {
    version: '1.0.599',
    date: '2026-10-13',
    notes: {
      en: [
        'Device information overlay: time, battery and signal, also on the grid.',
        'Retrain frames load again, with a skeleton while they load.',
      ],
      it: [
        'Overlay informazioni dispositivo: ora, batteria e segnale, anche in griglia.',
        'I frame di Retrain si caricano di nuovo, con uno scheletro durante il caricamento.',
      ],
    },
  },
  {
    version: '1.0.598',
    date: '2026-10-13',
    notes: {
      en: ['Recording and storage alerts now show their own names in notification rules.'],
      it: ['Gli avvisi di registrazione e archiviazione hanno i loro nomi nelle regole.'],
    },
  },
  {
    version: '1.0.597',
    date: '2026-10-13',
    notes: {
      en: ['Notification rules on recording and storage alerts now open on the phone.'],
      it: ['Le regole di notifica su registrazioni e archiviazione ora si aprono sul telefono.'],
    },
  },
  {
    version: '1.0.596',
    date: '2026-10-12',
    notes: {
      en: [
        'Phone battery overlay on live and the grid bar (Settings → Viewing).',
      ],
      it: [
        'Overlay batteria telefono su live e barra griglia (Impostazioni → Visione).',
      ],
    },
  },
  {
    version: '1.0.595',
    date: '2026-10-10',
    notes: {
      en: [
        'Library Retrain: browse corpus frames and manage collections (no labeling yet).',
      ],
      it: [
        'Library Retrain: sfoglia i frame del corpus e gestisci le collezioni (niente labeling ancora).',
      ],
    },
  },
  {
    version: '1.0.594',
    date: '2026-10-10',
    notes: {
      en: [
        'Library: admins can annotate staged retrain tracks (pick frames, boxes, save).',
      ],
      it: [
        'Library: gli admin possono annotare le tracce retrain in staging (frame, box, salva).',
      ],
    },
  },
  {
    version: '1.0.593',
    date: '2026-10-09',
    notes: {
      en: [
        'Theater: add-to-training sits next to Live on the playback bar when paused.',
      ],
      it: [
        'Theater: aggiungi-al-training è accanto a Live nella barra, in pausa.',
      ],
    },
  },
  {
    version: '1.0.592',
    date: '2026-10-09',
    notes: {
      en: [
        'Theater: admins can add the playhead frame to a training collection.',
        'Events mark tracks already used for training.',
      ],
      it: [
        'Theater: gli admin possono aggiungere il fotogramma a una collezione di training.',
        'Gli eventi segnano le tracce già usate per il training.',
      ],
    },
  },
  {
    version: '1.0.591',
    date: '2026-10-09',
    notes: {
      en: ['Live view no longer stops after two hours of watching.'],
      it: ['La live non si ferma più dopo due ore di visione.'],
    },
  },
  {
    version: '1.0.590',
    date: '2026-10-08',
    notes: {
      en: [
        'Settings is split into Account, Viewing, App and Advanced.',
        'Sign-in methods: password, authenticator app, passkeys and linked accounts.',
        'Your share links are listed under Account, with Revoke.',
        'Link sign-in accounts and add passkeys from the phone app.',
        'Sessions renew silently; signing out also ends the session on the hub.',
        'Active sessions in Sign-in methods: sign out one device, or all of them.',
        'Linking an account, turning off 2FA or removing a passkey asks for your password.',
      ],
      it: [
        'Impostazioni divise in Account, Visione, App e Avanzate.',
        'Metodi di accesso: password, app di autenticazione, passkey e account collegati.',
        'I tuoi link condivisi sono in Account, con Revoca.',
        "Collega account di accesso e aggiungi passkey dall'app sul telefono.",
        "Le sessioni si rinnovano da sole; uscire chiude la sessione anche sull'hub.",
        'Sessioni attive in Metodi di accesso: disconnetti un dispositivo o tutti.',
        'Collegare un account, disattivare la 2FA o rimuovere una passkey chiede la password.',
      ],
    },
  },
  {
    version: '1.0.589',
    date: '2026-10-07',
    notes: {
      en: [
        'The floating window starts live right away.',
        'Stream info and stats show live numbers in the web app.',
        'A multi-camera view in the player has the grid control bar.',
        'Settings profiles keep audio, quality, filters and favourites on each device.',
        'Dialogs open centred in the web app; track importance is off by default.',
      ],
      it: [
        'La finestra mobile parte subito in live.',
        "Info e statistiche dello stream mostrano i valori anche nell'app web.",
        'La vista multi-camera nel player ha la barra comandi della griglia.',
        'I profili lasciano audio, qualità, filtri e preferiti su ogni dispositivo.',
        "Finestre centrate nell'app web; importanza delle tracce spenta di default.",
      ],
    },
  },
  {
    version: '1.0.588',
    date: '2026-10-07',
    notes: {
      en: [
        'Recorded playback in the web app runs smoothly, without stalls.',
        'Playback controls fit on one row whenever there is room.',
      ],
      it: [
        "La riproduzione registrata nell'app web scorre senza scatti.",
        "I controlli di riproduzione stanno su una riga quando c'è spazio.",
      ],
    },
  },
  {
    version: '1.0.587',
    date: '2026-10-07',
    notes: {
      en: [
        'Full screen fills the screen in the web app.',
        'The web app connects over your local network when it can.',
        'Live view reaches full quality without reopening the stream.',
        'Stream statistics can sit in any corner.',
      ],
      it: [
        "Lo schermo intero riempie lo schermo anche nell'app web.",
        "L'app web si collega in rete locale quando può.",
        'Il live passa alla qualità piena senza riaprire lo stream.',
        'Le statistiche dello stream possono stare in qualsiasi angolo.',
      ],
    },
  },
  {
    version: '1.0.586',
    date: '2026-10-06',
    notes: {
      en: [
        'Playback controls no longer overlap; the speed menu opens on top.',
        'Sign-in names a wrong or non-Dominevo address right away.',
      ],
      it: [
        'I controlli di riproduzione non si sovrappongono; il menu velocità si apre sopra.',
        "L'accesso segnala subito un indirizzo errato o non Dominevo.",
      ],
    },
  },
  {
    version: '1.0.585',
    date: '2026-10-06',
    notes: {
      en: [
        'The Motion order now follows real motion on every camera.',
        'The motion border lights up again from live events.',
        'New system notifications: node restarting and node updating.',
      ],
      it: [
        "L'ordine Motion ora segue la motion reale di ogni telecamera.",
        'Il bordo motion torna ad accendersi con gli eventi live.',
        'Nuove notifiche di sistema: nodo in riavvio e nodo in aggiornamento.',
      ],
    },
  },
  {
    version: '1.0.584',
    date: '2026-10-06',
    notes: {
      en: [
        'The web app opens faster and loads camera tiles quicker.',
        'Enter signs you in; an unreachable server now says so.',
        'Addon updates have their own system-notification group.',
      ],
      it: [
        "L'app web si apre e carica le anteprime più in fretta.",
        'Invio fa il login; un server irraggiungibile ora lo dice.',
        'Gli aggiornamenti addon hanno un gruppo di notifiche tutto loro.',
      ],
    },
  },
  {
    version: '1.0.583',
    date: '2026-10-06',
    notes: {
      en: [
        'Cameras can be sorted by latest motion.',
        'Switch between saved servers in Settings, no sign-out needed.',
        'Alarm settings drop the recipients list: alarm rules decide who is told.',
      ],
      it: [
        'Le telecamere si possono ordinare per ultimo movimento.',
        'Passa da un server salvato all’altro in Impostazioni, senza uscire.',
        'Le impostazioni allarme perdono i destinatari: decidono le regole allarme.',
      ],
    },
  },
  {
    version: '1.0.582',
    date: '2026-10-04',
    notes: {
      en: [
        'Stream quality chip shows the tier you picked.',
        'Quality button no longer shows a down arrow.',
      ],
      it: [
        'Il chip qualità mostra il livello che hai scelto.',
        'Il pulsante qualità non ha più la freccia verso il basso.',
      ],
    },
  },
  {
    version: '1.0.580',
    date: '2026-10-04',
    notes: {
      en: [
        'Chosen stream quality sticks after a camera swap.',
        'Exiting fullscreen returns the phone to portrait.',
        'Timeline toolbar no longer wraps onto a second line.',
      ],
      it: [
        'La qualità stream scelta resta dopo un cambio camera.',
        'Uscendo dal fullscreen il telefono torna in verticale.',
        'La toolbar della timeline non va più a capo.',
      ],
    },
  },
  {
    version: '1.0.579',
    date: '2026-10-03',
    notes: {
      en: ['Away from home, playback always uses the lowest stream quality.'],
      it: ['Fuori rete locale, la riproduzione usa sempre la qualità più bassa.'],
    },
  },
  {
    version: '1.0.578',
    date: '2026-10-03',
    notes: {
      en: [
        'Event seek opens on the exact moment.',
        'Timeline duration menu stays above its chip.',
        'Date picker is shorter, with a Today row.',
      ],
      it: [
        'Il seek evento apre sull’istante esatto.',
        'Il menu durata resta sopra il chip.',
        'Il selettore data è più basso, con la riga Oggi.',
      ],
    },
  },
  {
    version: '1.0.577',
    date: '2026-10-02',
    notes: {
      en: [
        'Timeline Auto zoom follows scrub speed; slow tightens to 15 minutes.',
        'The time-range menu includes Auto and 15 minutes.',
      ],
      it: [
        'Zoom Auto della timeline segue la velocità di scrub; lento stringe a 15 minuti.',
        'Il menu durata include Auto e 15 minuti.',
      ],
    },
  },
  {
    version: '1.0.576',
    date: '2026-10-02',
    notes: {
      en: ['Filter menus open again after the timeline range fix.'],
      it: ['I menu filtro si riaprono dopo il fix della durata timeline.'],
    },
  },
  {
    version: '1.0.575',
    date: '2026-10-02',
    notes: {
      en: [
        'Timeline opens on 30 minutes.',
        'An event opens 10 seconds before it.',
        'The time-range menu opens above the chip.',
      ],
      it: [
        'La timeline si apre su 30 minuti.',
        'Un evento apre 10 secondi prima.',
        'Il menu della durata si apre sopra il chip.',
      ],
    },
  },
  {
    version: '1.0.574',
    date: '2026-10-02',
    notes: {
      en: ['Rules: Immediate, grouped waits for subjects and sends one mosaic.'],
      it: ['Regole: Immediata raggruppata attende i soggetti e invia un mosaico.'],
    },
  },
  {
    version: '1.0.573',
    date: '2026-10-02',
    notes: {
      en: ['Alarm: opens on the first mode that checks a sensor.'],
      it: ['Allarme: si apre sulla prima modalità che controlla dei sensori.'],
    },
  },
  {
    version: '1.0.572',
    date: '2026-10-02',
    notes: {
      en: ['Alarm: pick a mode at the top; each mode is one short summary, its delays and its sensors sorted by name.'],
      it: ['Allarme: scegli la modalità in alto; ogni modalità mostra un riepilogo breve, i suoi ritardi e i sensori in ordine di nome.'],
    },
  },
  {
    version: '1.0.571',
    date: '2026-10-02',
    notes: {
      en: [
        'Alarm: each mode lists only the sensors its rules cover, in the same table, rows and fields as the rest of the app.',
      ],
      it: [
        "Allarme: ogni modalità elenca solo i sensori coperti dalle sue regole, con la stessa tabella, righe e campi del resto dell'app.",
      ],
    },
  },
  {
    version: '1.0.570',
    date: '2026-10-02',
    notes: {
      en: [
        'Alarm: exit, entry and siren delays can be set per arm mode (unset modes keep the default).',
        'Alarm: each mode lists its sensors in a table with their state and a switch to stop a sensor from blocking the arm.',
        'Device picker: filter by device type, area and location, with a button to reset the filters.',
      ],
      it: [
        'Allarme: i ritardi di uscita, front door e sirena si impostano per modalità (senza valore vale il default).',
        'Allarme: ogni modalità elenca i sensori in una tabella con lo stato e uno switch per non bloccare l\'inserimento.',
        'Selezione dispositivi: filtri per tipo, area e posizione, con un pulsante per azzerarli.',
      ],
    },
  },
  {
    version: '1.0.569',
    date: '2026-10-01',
    notes: {
      en: [
        'A scheduled system summary can be sent as one notification per category (offline devices, batteries, consumables, ...).',
        'Testing a summary rule now sends the current summary.',
      ],
      it: [
        'Il riepilogo programmato di sistema può arrivare come una notifica per categoria (dispositivi offline, batterie, consumabili, ...).',
        'Il test di una regola di riepilogo ora invia il riepilogo attuale.',
      ],
    },
  },
  {
    version: '1.0.568',
    date: '2026-10-01',
    notes: {
      en: ['Deleting a rule asks for confirmation in the standard dialog.'],
      it: ["L'eliminazione di una regola chiede conferma con la finestra standard."],
    },
  },
  {
    version: '1.0.567',
    date: '2026-10-01',
    notes: {
      en: [
        'A person who steps out of frame for a few seconds stays the same track.',
        'A track fused into another still opens from its old link.',
        'Rule editor: the Advanced section is unified across rule kinds.',
        'Cooldown defaults to separate windows per class.',
        'Sensor rules attach one snapshot, not a choice of media.',
        'The device picker lists only devices the rule kind can target.',
      ],
      it: [
        "Una persona che esce dall'inquadratura per pochi secondi resta la stessa traccia.",
        "Una traccia fusa in un'altra si apre ancora dal suo vecchio collegamento.",
        'Editor regole: la sezione Avanzate è unificata per ogni tipo di regola.',
        'Il cooldown usa di default finestre separate per classe.',
        "Le regole sui sensori allegano un'unica foto, senza scelta del media.",
        'Il selettore dispositivi mostra solo quelli compatibili con la regola.',
      ],
    },
  },
  {
    version: '1.0.566',
    date: '2026-10-01',
    notes: {
      en: [
        'Rules are sorted by name, and tapping anywhere on a rule opens it.',
        'A Snooze switch on each rule silences it for 30 minutes.',
        'Deleting a rule asks for confirmation right on the button.',
        'Rule conditions are all shown; source and zone crossing moved to Advanced.',
        'Faces, zones and labels use the same Only / All except picker as classes.',
        'Zones are listed as "camera:zone", from every camera.',
        'Zone crossing: Entering, Leaving or Either — Entering by default.',
        'New detection rules watch the pipeline; sounds are no longer offered as classes.',
        'Device and scene states are shown as readable words.',
      ],
      it: [
        'Le regole sono ordinate per nome e un tocco ovunque sulla regola la apre.',
        'Un interruttore Silenzia su ogni regola la silenzia per 30 minuti.',
        'Eliminare una regola chiede conferma direttamente sul pulsante.',
        'Le condizioni sono tutte visibili; sorgente e attraversamento zona sono in Avanzate.',
        'Volti, zone ed etichette usano lo stesso selettore delle classi.',
        'Le zone sono elencate come "camera:zona", da tutte le camere.',
        'Attraversamento zona: In entrata, In uscita o Entrambe — In entrata di default.',
        'Le nuove regole di rilevamento usano la pipeline; i suoni non sono più tra le classi.',
        'Gli stati di dispositivi e scene sono mostrati in parole leggibili.',
      ],
    },
  },
  {
    version: '1.0.565',
    date: '2026-09-29',
    notes: {
      en: [
        'The "Groups" view is gone from the timeline, Events and the Recent reel: they always list subjects now.',
        'Summary rules no longer offer "one line is a group"; a rule that had it now lists subjects.',
      ],
      it: [
        'La vista «Gruppi» è stata rimossa da timeline, Eventi e striscia Recenti: ora mostrano sempre i soggetti.',
        'Le regole di riepilogo non offrono più «una riga è un gruppo»; una regola che lo usava ora elenca i soggetti.',
      ],
    },
  },
  {
    version: '1.0.564',
    date: '2026-09-26',
    notes: {
      en: [
        'Device and system rules can send a scheduled summary instead of one notification per event.',
        'Summary rules show their send times in the list, e.g. "Summary · daily 08:00".',
        'Semantic search in Events uses the server\'s own score threshold unless you set one.',
        'On a server that does not support summaries yet, the app says the rule stayed instant and keeps its active hours.',
      ],
      it: [
        'Le regole dei dispositivi e di sistema possono inviare un riepilogo pianificato invece di una notifica per evento.',
        'Le regole di riepilogo mostrano gli orari di invio nell\'elenco, ad es. "Riepilogo · ogni giorno 08:00".',
        'La ricerca semantica negli Eventi usa la soglia di punteggio del server, salvo che tu ne imposti una.',
        'Su un server che non supporta ancora i riepiloghi, l\'app avvisa che la regola è rimasta immediata e ne conserva le fasce orarie.',
      ],
    },
  },
  {
    version: '1.0.563',
    date: '2026-09-26',
    notes: {
      en: [
        'Sensor rules now pick from your sensors, not cameras.',
        "A rule's overview lists the devices it is active on.",
        'Selected devices are always all shown, with no "show more".',
        'The "off" note is gone where the switch already says it.',
      ],
      it: [
        'Le regole dei sensori ora scelgono tra i sensori, non tra le camere.',
        'La panoramica di una regola elenca i dispositivi su cui è attiva.',
        'I dispositivi selezionati sono sempre tutti visibili, senza "mostra altri".',
        'Niente più scritta "disattivata" dove c\'è già l\'interruttore.',
      ],
    },
  },
  {
    version: '1.0.562',
    date: '2026-09-26',
    notes: {
      en: [
        'Device rules can set their own consumable threshold (1–95 %).',
        'Robot vacuum tank alerts: tank low, tank full, back to normal.',
      ],
      it: [
        'Le regole dei dispositivi possono avere una propria soglia dei consumabili (1–95 %).',
        'Avvisi dei serbatoi del robot: serbatoio basso, pieno, tornato normale.',
      ],
    },
  },
  {
    version: '1.0.561',
    date: '2026-09-26',
    notes: {
      en: [
        'Rules: pick All, Only these or All except these for devices and classes, with a smarter class picker.',
        'Sensor rules can notify only when a sensor triggers, or only when it clears.',
        'Each rule shows its last run; tap it for the delivery history (admins).',
        'Rule cards keep the name readable, with the switch, Edit and Delete on one row.',
        'The device picker groups by zone, location or not at all.',
      ],
      it: [
        'Regole: scegli Tutti, Solo questi o Tutti tranne questi per dispositivi e classi, con un selettore classi migliore.',
        'Le regole dei sensori possono notificare solo quando il sensore scatta, o solo quando rientra.',
        "Ogni regola mostra l'ultima esecuzione; toccala per lo storico degli invii (admin).",
        'Le schede delle regole mostrano sempre il nome, con interruttore, Modifica ed Elimina su una riga.',
        'Il selettore dispositivi raggruppa per zona, posizione o nessuno.',
      ],
    },
  },
  {
    version: '1.0.560',
    date: '2026-09-26',
    notes: {
      en: [
        'System alerts are now three rule kinds: device events, system and alarm, each with its own settings.',
        'System rules pick nodes and packages from a list instead of typed names.',
        'A rule that mixes families is shown read-only, marked to recreate.',
      ],
      it: [
        'Gli avvisi di sistema sono ora tre tipi di regola: eventi dispositivi, sistema e allarme.',
        'Le regole di sistema scelgono nodi e pacchetti da un elenco, non più a testo libero.',
        'Una regola che mescola famiglie è in sola lettura, segnata da ricreare.',
      ],
    },
  },
  {
    version: '1.0.559',
    date: '2026-09-26',
    notes: {
      en: [
        'Sensor rules can send one mosaic of every linked camera, or one picture per camera.',
        'Clip thumbnails load one at a time per camera and no longer hammer it with retries.',
        'PTZ Home is greyed out when the camera has no home position set.',
      ],
      it: [
        'Le regole dei sensori inviano un mosaico di tutte le camere collegate, o una foto per camera.',
        'Le anteprime delle clip arrivano una alla volta per camera, senza raffiche di tentativi.',
        'Il tasto PTZ "posizione iniziale" è disattivato se la camera non ne ha una impostata.',
      ],
    },
  },
  {
    version: '1.0.558',
    date: '2026-09-25',
    notes: {
      en: [
        'Live quality now climbs on a good connection instead of staying stuck on low.',
        'Rules for batteries and consumables have their own section.',
        'System-event rules can exclude devices.',
        'A new compact device picker, with search and groups.',
        "The alarm's non-blocking list offers every door, window and lock.",
      ],
      it: [
        'La qualità live ora sale con una buona connessione invece di restare su bassa.',
        'Le regole per batterie e consumabili hanno una sezione dedicata.',
        'Le regole sugli eventi di sistema possono escludere dispositivi.',
        'Un nuovo selettore di dispositivi compatto, con ricerca e gruppi.',
        "La lista non bloccante dell'allarme propone ogni porta, finestra e serratura.",
      ],
    },
  },
  {
    version: '1.0.557',
    date: '2026-09-25',
    notes: {
      en: [
        'Rules are edited per kind, on their own screens, like the admin UI.',
        'Text fields offer the placeholders of that rule: tap to insert, with a live preview.',
        'Timelapse and summary rules expose every field; admins can test a rule from the phone.',
        'A device that no longer exists shows as "removed" and can be deselected.',
        'Alarm: every mode, what is open when arming is refused, and Arm anyway for admins.',
        'Disarm is always available, and admins can configure the alarm from the phone.',
      ],
      it: [
        'Le regole si modificano per tipo, su schermate dedicate, come nell\'admin UI.',
        'I campi di testo propongono i segnaposto della regola: tocca per inserire, con anteprima.',
        'Timelapse e riepiloghi hanno tutti i campi; gli admin possono provare una regola dal telefono.',
        'Un dispositivo che non esiste più appare come "rimosso" e si può togliere.',
        'Allarme: tutte le modalità, cosa è aperto quando è rifiutato, e Arma comunque per gli admin.',
        'Disarma è sempre disponibile, e gli admin configurano l\'allarme dal telefono.',
      ],
    },
  },
  {
    version: '1.0.556',
    date: '2026-09-24',
    notes: {
      en: ['A camera function with a warning now shows whether it is ON — the privacy mask could never look enabled.'],
      it: ['Una funzione con un avviso ora mostra se è ACCESA: la privacy mask non poteva mai sembrarlo.'],
    },
  },
  {
    version: '1.0.555',
    date: '2026-09-24',
    notes: {
      en: ['A shutter on its way up or down makes the button you pressed pulse.'],
      it: ['Una tapparella che sta salendo o scendendo fa pulsare il tasto che hai premuto.'],
    },
  },
  {
    version: '1.0.554',
    date: '2026-09-24',
    notes: {
      en: [
        'Closing clip mode returns to the recording at the moment the clip was at.',
        'The privacy-mask switch no longer looks locked when the camera has no zone drawn.',
      ],
      it: [
        'Chiudendo la modalità clip si torna alla registrazione nel punto in cui era la clip.',
        "L'interruttore della privacy mask non sembra più bloccato quando la camera non ha zone disegnate.",
      ],
    },
  },
  {
    version: '1.0.553',
    date: '2026-09-24',
    notes: {
      en: [
        'Recordings read the source each camera is set to, and you can pick it per camera.',
        'The camera reel says it is loading instead of looking like you own one camera.',
      ],
      it: [
        'Le registrazioni leggono la sorgente impostata per ogni camera, e la scegli tu camera per camera.',
        'La striscia delle camere dice che sta caricando, invece di sembrare che ne hai una sola.',
      ],
    },
  },
  {
    version: '1.0.552',
    date: '2026-09-24',
    notes: {
      en: ['A clip the camera cut short now says so, with how much arrived.'],
      it: ['Una clip che la camera ha troncato ora lo dice, e quanto ne \u00e8 arrivato.'],
    },
  },
  {
    version: '1.0.551',
    date: '2026-09-24',
    notes: {
      en: [
        'A clip silent because of the speed now says so, on the speaker.',
        'Recorded playback reaches 8\u00d7.',
      ],
      it: [
        'Una clip muta per via della velocit\u00e0 ora lo dice, sull\u2019altoparlante.',
        'La riproduzione delle registrazioni arriva a 8\u00d7.',
      ],
    },
  },
  {
    version: '1.0.550',
    date: '2026-09-23',
    notes: {
      en: ['Renaming a linked device is a field in the row now, and no longer hangs the app.'],
      it: ['Rinominare un dispositivo collegato si fa nella riga, e non blocca pi\u00f9 l\u2019app.'],
    },
  },
  {
    version: '1.0.549',
    date: '2026-09-23',
    notes: {
      en: ['Turning the sound back on now really turns it back on, clips included.'],
      it: ['Riaccendere l\u2019audio ora lo riaccende davvero, clip comprese.'],
    },
  },
  {
    version: '1.0.548',
    date: '2026-09-23',
    notes: {
      en: ['In a linked device\u2019s edit mode, the name now looks tappable \u2014 it always was.'],
      it: ['Nella modifica di un dispositivo collegato il nome ora si vede che si tocca.'],
    },
  },
  {
    version: '1.0.547',
    date: '2026-09-23',
    notes: {
      en: [
        'A clip now repeats when it ends. There is a loop switch beside the transport.',
        'A clip that simply finished no longer looks like a fault.',
      ],
      it: [
        'Una clip ora si ripete alla fine. L\u2019interruttore \u00e8 accanto ai comandi.',
        'Una clip che \u00e8 semplicemente finita non sembra pi\u00f9 un errore.',
      ],
    },
  },
  {
    version: '1.0.546',
    date: '2026-09-23',
    notes: {
      en: [
        'Tapping a clip brings it to the middle of the timeline.',
        'Reolink clips play again — the camera was being asked with the wrong handle.',
      ],
      it: [
        'Toccare una clip la porta al centro della linea del tempo.',
        'Le clip Reolink ripartono: chiedevamo alla camera con la maniglia sbagliata.',
      ],
    },
  },
  {
    version: '1.0.545',
    date: '2026-09-23',
    notes: {
      en: [
        'The cursor moves as you drag away from live, not when you let go.',
        'The speed menu lists only the speeds your camera has, with no note.',
        'A camera recorded on events opens on its clips.',
      ],
      it: [
        'Il cursore si sposta mentre trascini via dal live, non quando lasci.',
        'Il menu velocit\u00e0 elenca solo quelle che la camera ha, senza scritte.',
        'Una camera registrata a eventi si apre sulle sue clip.',
      ],
    },
  },
  {
    version: '1.0.544',
    date: '2026-09-23',
    notes: {
      en: ['Tapping a clip sends one command to the camera instead of two.'],
      it: ['Toccare una clip manda un comando solo alla camera invece di due.'],
    },
  },
  {
    version: '1.0.543',
    date: '2026-09-23',
    notes: {
      en: [
        'The cursor now slides between its two positions instead of jumping there.',
        'Hikvision clips no longer stop after a few seconds.',
      ],
      it: [
        'Il cursore ora scivola fra le sue due posizioni invece di saltarci.',
        'Le clip Hikvision non si fermano pi\u00f9 dopo qualche secondo.',
      ],
    },
  },
  {
    version: '1.0.542',
    date: '2026-09-23',
    notes: {
      en: [
        'Away from live the cursor sits mid-screen, so a cluster you tap fits on it.',
        'Previous updates are tucked behind one panel, leaving the newest room to breathe.',
      ],
      it: [
        'Lontano dal live il cursore sta a met\u00e0 schermo, cos\u00ec il cluster che tocchi ci sta tutto.',
        'Gli aggiornamenti precedenti stanno dietro un pannello, e il pi\u00f9 recente ha spazio.',
      ],
    },
  },
  {
    version: '1.0.541',
    date: '2026-09-23',
    notes: {
      en: [
        'While a clip plays the timeline stays put: no cursor, and scrolling does nothing.',
        'Scrolling to the top of a clip list no longer jumps you back to live.',
      ],
      it: [
        'Mentre una clip gira la linea del tempo sta ferma: niente cursore, e scorrere non fa nulla.',
        'Scorrere in cima a una lista di clip non ti riporta pi\u00f9 al live.',
      ],
    },
  },
  {
    version: '1.0.540',
    date: '2026-09-23',
    notes: {
      en: [
        'The oldest clips can be scrolled under the cursor again.',
        'The cursor reads the clip on the frame, not a time it is not at.',
        'The timeline follows the clip that is playing; drag it and it lets go.',
      ],
      it: [
        'Le clip pi\u00f9 vecchie si possono di nuovo portare sotto il cursore.',
        'Il cursore legge la clip nel riquadro, non un orario che non le appartiene.',
        'La linea del tempo segue la clip in riproduzione; se la trascini, si sgancia.',
      ],
    },
  },
  {
    version: '1.0.539',
    date: '2026-09-23',
    notes: {
      en: [
        'The timeline follows the clip that is playing, and stops when you drag it.',
        'Speeds a camera cannot really do are greyed out instead of pretending.',
        'Download now asks which quality, and the file lands in your exports.',
        'A clip you have not seen before gets a picture, taken from its middle.',
        'Clips that would not start on the studio and laundry cameras now do.',
      ],
      it: [
        'La linea del tempo segue la clip in riproduzione e si ferma se la trascini.',
        'Le velocit\u00e0 che una telecamera non sa fare sono spente invece di fingere.',
        'Il download ora chiede la qualit\u00e0, e il file finisce nelle esportazioni.',
        'Una clip mai vista prima ora ha una foto, presa dal suo centro.',
        'Le clip che non partivano su studio e laundry adesso partono.',
      ],
    },
  },
  {
    version: '1.0.538',
    date: '2026-09-23',
    notes: {
      en: [
        'A camera that just woke no longer shows its old sleeping snapshot.',
        'The speed menu opens upward, so it no longer covers the clip track.',
        'Clip controls now offer only what the camera can really do.',
        'Tapping anywhere outside a grid panel closes it.',
      ],
      it: [
        'Una telecamera appena sveglia non mostra pi\u00f9 la vecchia foto di quando dormiva.',
        'Il menu della velocit\u00e0 si apre verso l\u2019alto e non copre pi\u00f9 la barra della clip.',
        'I comandi delle clip offrono solo ci\u00f2 che la telecamera sa fare davvero.',
        'Toccando fuori da un pannello della griglia, il pannello si chiude.',
      ],
    },
  },
  {
    version: '1.0.537',
    date: '2026-09-22',
    notes: {
      en: ['A clip tapped while the player is starting now plays, instead of the live view.'],
      it: [
        'Una clip toccata mentre il player sta partendo adesso parte davvero, invece del live.',
      ],
    },
  },
  {
    version: '1.0.536',
    date: '2026-09-22',
    notes: {
      en: [
        'One devices panel everywhere, with the camera functions under it.',
        'Edit that panel: reorder, rename, re-icon, hide, and add your own devices.',
        'Linked devices are now edited in the admin UI, not here.',
        'The privacy-mask switch works with no zones drawn.',
        'A clip\u2019s progress bar no longer snaps forward when dragged back.',
        '157 icons to choose from, with search.',
      ],
      it: [
        'Un solo pannello dispositivi ovunque, con sotto le funzioni della telecamera.',
        'Modifica quel pannello: riordina, rinomina, cambia icona, nascondi e aggiungi dispositivi tuoi.',
        'I dispositivi collegati si modificano dall\u2019interfaccia admin, non pi\u00f9 da qui.',
        'L\u2019interruttore della maschera privacy funziona anche senza zone disegnate.',
        'La barra di una clip non scatta pi\u00f9 in avanti se la trascini indietro.',
        '157 icone fra cui scegliere, con ricerca.',
      ],
    },
  },
  {
    version: '1.0.535',
    date: '2026-09-22',
    notes: {
      en: [
        'Clips start faster. When a camera\u2019s list comes up, the hub now fetches its newest few clips in the background, so the first ones you open are already there \u2014 on a hub camera that was a 6\u20138 s wait per clip, now a fraction of a second. Never on a battery camera that would have to wake for it.',
        'Opening a clip now shows that it is loading: the ring around the play button turns while the file is being fetched and stops when it plays. Before, the frame just sat there until the clip appeared.',
        'The quality badge by the play button now works on the web too. It used to show only in the app.',
        'A live recording in progress stops when you open a clip, and asks whether to keep what it captured. It used to keep recording the clip as if it were the live picture.',
        'Tapping a clip plays the clip. It used to start the live view instead: the command was sent once, at the tap, and the player is created BY that tap \u2014 so it arrived before there was anything to receive it, and what came up was the live edge. Previous/next clip fell in the same hole, which is why they appeared to do nothing.',
      ],
      it: [
        'Le clip partono pi\u00f9 in fretta. Quando compare la lista di una telecamera, l\u2019hub scarica in sottofondo le sue clip pi\u00f9 recenti, cos\u00ec le prime che apri sono gi\u00e0 pronte \u2014 su una telecamera dell\u2019hub erano 6\u20138 s di attesa a clip, ora una frazione di secondo. Mai su una telecamera a batteria che dovrebbe svegliarsi per farlo.',
        'Aprire una clip adesso mostra che sta caricando: l\u2019anello attorno al tasto play gira mentre il file viene scaricato e si ferma quando parte. Prima il riquadro restava fermo finch\u00e9 la clip non compariva.',
        'Il badge della qualit\u00e0 accanto al tasto play adesso funziona anche sul web. Prima compariva solo nell\u2019app.',
        'Una registrazione live in corso si ferma quando apri una clip, e chiede se tenere quanto catturato. Prima continuava a registrare la clip come se fosse il live.',
        'Toccare una clip riproduce la clip. Prima partiva il live: il comando veniva inviato una volta sola, al tocco, e il player nasce PROPRIO da quel tocco \u2014 quindi arrivava prima che ci fosse qualcosa ad ascoltarlo, e a schermo veniva il live. Clip precedente/successiva cadevano nello stesso buco, ed \u00e8 per questo che sembravano non fare nulla.',
      ],
    },
  },
  {
    version: '1.0.534',
    date: '2026-09-22',
    notes: {
      en: [
        'A clip in the frame now shows where you are inside it: a position track under the transport, with the file\u2019s real length once the hub has measured it, and a drag along it that seeks inside the clip. While the length is not known yet the track says so instead of pretending the file is empty.',
        'Go live now really leaves the clip \u2014 the frame goes back to the live view (or the poster, on a battery camera). Previous/next still keep you in the list.',
        'Play/pause on a clip is the clip\u2019s own pause. Opened from the live edge, it used to run the live pause instead, which took the player down and the clip with it.',
        'Seeking inside a clip stays inside the clip. A release used to land on the recorder\u2019s footage at a nonsense moment and the file was gone.',
        'A clip in the frame now keeps its controls. Play/pause, speed, frame-step, previous/next clip and Go live are all there — before, opening a clip took the whole bar away, because the bar was asking whether the picture was live and a clip leaves the session exactly where it was.',
        'A camera whose current day is empty now looks back by itself, up to fourteen days, and says how far it has got. It used to show “No clips” straight away and only reveal the earlier ones once you dragged the list by hand.',
        'When a source cannot answer, the reason is now printed. The sentence used to arrive with the placeholder still in it.',
      ],
      it: [
        'Una clip nel riquadro adesso mostra a che punto sei: una traccia di posizione sotto i controlli, con la durata reale del file appena l\u2019hub l\u2019ha misurata, e un trascinamento lungo la traccia per cercare dentro la clip. Finch\u00e9 la durata non \u00e8 nota la traccia lo dice, invece di fingere che il file sia vuoto.',
        'Vai al live adesso esce davvero dalla clip \u2014 il riquadro torna al live (o al poster, su una telecamera a batteria). Precedente/successiva restano nella lista.',
        'Play/pausa su una clip \u00e8 la pausa della clip. Aperta dal live, prima eseguiva la pausa del live, che smontava il player e con lui la clip.',
        'Cercare dentro una clip resta dentro la clip. Prima il rilascio finiva sulle registrazioni in un istante senza senso e il file spariva.',
        'Una clip nel riquadro adesso mantiene i suoi controlli. Play/pausa, velocità, avanzamento a fotogramma, clip precedente/successiva e Vai al live ci sono tutti — prima aprire una clip faceva sparire l’intera barra, perché la barra chiedeva se l’immagine fosse il live e una clip lascia la sessione esattamente dov’era.',
        'Una telecamera il cui giorno corrente è vuoto adesso cerca da sola nei giorni precedenti, fino a quattordici, e dice a che punto è arrivata. Prima mostrava subito “Nessuna clip” e le più vecchie comparivano solo trascinando la lista a mano.',
        'Quando una sorgente non può rispondere, adesso il motivo viene scritto. Prima la frase arrivava con il segnaposto ancora dentro.',
      ],
    },
  },
  {
    version: '1.0.533',
    date: '2026-09-21',
    notes: {
      en: [
        'While a clip is playing, the time around the picture is the clip\u2019s own. It used to keep showing wherever the timeline had been left, which made a card from the afternoon sit under a frame claiming the evening \u2014 and made the list look wrong when it was not.',
      ],
      it: [
        'Mentre una clip \u00e8 in riproduzione, l\u2019ora attorno all\u2019immagine \u00e8 quella della clip. Prima continuava a mostrare il punto in cui era rimasta la timeline, cos\u00ec una scheda del pomeriggio finiva sotto un riquadro che dichiarava la sera \u2014 e faceva sembrare sbagliata la lista, che non lo era.',
      ],
    },
  },
  {
    version: '1.0.532',
    date: '2026-09-21',
    notes: {
      en: [
        'A camera that was asleep is no longer woken after a clip finishes. Playing a clip brings the player up, and until now nothing took that reason away again \u2014 so the player stayed up and the live stream started by itself.',
      ],
      it: [
        'Una camera che dormiva non viene pi\u00f9 svegliata quando una clip finisce. Riprodurre una clip accende il player, e finora nulla toglieva pi\u00f9 quel motivo \u2014 cos\u00ec il player restava acceso e la diretta partiva da sola.',
      ],
    },
  },
  {
    version: '1.0.531',
    date: '2026-09-21',
    notes: {
      en: [
        'Clips from a camera\u2019s own storage play, instead of flashing for an instant and stopping. The hub was asking the wrong source for the file \u2014 Dominevo\u2019s own recorder, which has no file behind a clip the camera wrote \u2014 because nothing said which source the clip came from.',
      ],
      it: [
        'Le clip dall\u2019archivio della camera si riproducono, invece di lampeggiare un istante e fermarsi. L\u2019hub chiedeva il file alla sorgente sbagliata \u2014 il registratore di Dominevo, che dietro una clip scritta dalla camera non ha alcun file \u2014 perché nessuno diceva da quale sorgente venisse la clip.',
      ],
    },
  },
  {
    version: '1.0.530',
    date: '2026-09-21',
    notes: {
      en: [
        'Clips from a camera\u2019s own storage play. On a camera that is asleep the player is deliberately kept down so nothing wakes it, and the command to play a clip was dropped into that gap without a word. A clip now brings the player up and opens straight on the file \u2014 the camera is never dialled.',
      ],
      it: [
        'Le clip dall\u2019archivio della camera si riproducono. Su una camera che dorme il player resta spento apposta perch\u00e9 nulla la svegli, e il comando per riprodurre una clip finiva in quel vuoto senza una parola. Ora una clip accende il player e apre direttamente sul file \u2014 la camera non viene mai contattata.',
      ],
    },
  },
  {
    version: '1.0.529',
    date: '2026-09-21',
    notes: {
      en: [
        'The download button on a clip says it is working. It fetches a file of several megabytes, and until now a press looked exactly like a press that did nothing.',
      ],
      it: [
        'Il pulsante di scaricamento su una clip dice che sta lavorando. Scarica un file di diversi megabyte, e finora premerlo era identico a premere qualcosa che non fa niente.',
      ],
    },
  },
  {
    version: '1.0.528',
    date: '2026-09-21',
    notes: {
      en: [
        'In the clips view the timeline no longer seeks while you scroll. Browsing the list moves the list and nothing else \u2014 the rule was written months ago and only one of its four parts was ever obeyed.',
      ],
      it: [
        'Nella vista clip la timeline non cerca pi\u00f9 mentre scorri. Sfogliare la lista muove la lista e nient\u2019altro \u2014 la regola era scritta da mesi e di quattro sue parti ne veniva rispettata una.',
      ],
    },
  },
  {
    version: '1.0.527',
    date: '2026-09-21',
    notes: {
      en: [
        'Clip thumbnails appear. They were being requested without the session\u2019s credentials, so the hub refused every one of them and the cards went black \u2014 a clip still now gets its credentials from the same single place as every other image on the timeline.',
      ],
      it: [
        'Le miniature delle clip compaiono. Venivano richieste senza le credenziali della sessione, quindi l\u2019hub le rifiutava tutte e le schede restavano nere \u2014 ora un\u2019immagine di clip prende le credenziali dallo stesso unico posto di ogni altra immagine della timeline.',
      ],
    },
  },
  {
    version: '1.0.526',
    date: '2026-09-21',
    notes: {
      en: [
        'Clip thumbnails render, and the second look at a clip is instant. A still the camera already holds now goes straight to the image cache with the session\u2019s credentials, so it is kept on the device instead of being downloaded and re-encoded every time \u2014 and it no longer trips the limit that printed an error across every card.',
      ],
      it: [
        'Le miniature delle clip si vedono, e riaprire una clip \u00e8 istantaneo. Un\u2019immagine che la camera ha gi\u00e0 va ora direttamente alla cache immagini con le credenziali della sessione, quindi resta sul dispositivo invece di essere riscaricata e ricodificata ogni volta \u2014 e non incappa pi\u00f9 nel limite che stampava un errore su ogni scheda.',
      ],
    },
  },
  {
    version: '1.0.525',
    date: '2026-09-21',
    notes: {
      en: [
        'Clips from a camera\u2019s own storage get their thumbnails back. Those rows carry a still the camera already holds, and the card was only ever passed the OTHER kind of address \u2014 so no thumbnail was ever requested, on any of them.',
      ],
      it: [
        'Le clip dall\u2019archivio della camera ritrovano le loro miniature. Quelle righe portano un\u2019immagine che la camera ha gi\u00e0, e alla scheda veniva passato solo l\u2019ALTRO tipo di indirizzo \u2014 quindi nessuna miniatura veniva mai richiesta, su nessuna di esse.',
      ],
    },
  },
  {
    version: '1.0.524',
    date: '2026-09-21',
    notes: {
      en: [
        'While a clip is playing in the camera\u2019s picture, the timeline no longer drives the player. Scrolling used to re-arm a seek into the live session behind the clip, which left the picture loading on cameras that record only on events.',
        'The clip surface now reports what it did \u2014 how many rows a list returned, how many stills were served, queued or refused, and what playback resolved to \u2014 so a camera whose clips do not appear can be diagnosed from the logs instead of guessed at.',
      ],
      it: [
        'Mentre una clip \u00e8 in riproduzione nell\u2019immagine della camera, la timeline non pilota pi\u00f9 il player. Prima lo scorrimento riarmava una ricerca sulla sessione dal vivo dietro la clip, e l\u2019immagine restava in caricamento sulle camere che registrano solo a eventi.',
        'La superficie clip ora riferisce quel che ha fatto \u2014 quante righe ha restituito un elenco, quante miniature sono state servite, messe in coda o rifiutate, e a cosa si \u00e8 risolta la riproduzione \u2014 cos\u00ec una camera le cui clip non compaiono si diagnostica dai log invece che a intuito.',
      ],
    },
  },
  {
    version: '1.0.523',
    date: '2026-09-21',
    notes: {
      en: [
        'The camera dot no longer claims a camera is not recording when it simply could not be asked. A recording state that failed to load now shows as unknown, in grey, instead of the green of a camera that is idle — and the timeline says the same about a footage band it could not read.',
        'A finger bouncing off the glass at the end of a pinch no longer advances the zoom a step.',
        'Zooming into a camera no longer follows you out of it: the zoom resets when you open a camera, instead of surviving until the app is killed.',
      ],
      it: [
        'Il pallino della camera non afferma più che una camera non registra quando semplicemente non è riuscito a chiederlo. Uno stato di registrazione che non si è caricato ora appare come sconosciuto, in grigio, invece del verde di una camera ferma — e la timeline dice lo stesso di una fascia di filmato che non ha potuto leggere.',
        'Un dito che rimbalza sul vetro alla fine di una pizzicata non fa più avanzare lo zoom di un gradino.',
        'Lo zoom su una camera non ti segue più fuori: si azzera all’apertura di una camera, invece di sopravvivere finché l’app non viene chiusa.',
      ],
    },
  },
  {
    version: '1.0.522',
    date: '2026-09-21',
    notes: {
      en: [
        'Previous and next clip are on the playback controls. While a clip is playing in the camera\u2019s picture, the two skip buttons step between clips instead of jumping ten seconds \u2014 inside a clip, what comes before and after is another clip.',
      ],
      it: [
        'Clip precedente e successiva sono nei comandi di riproduzione. Mentre una clip \u00e8 in riproduzione nell\u2019immagine della camera, i due pulsanti laterali passano da una clip all\u2019altra invece di saltare dieci secondi \u2014 dentro una clip, ci\u00f2 che viene prima e dopo \u00e8 un\u2019altra clip.',
      ],
    },
  },
  {
    version: '1.0.521',
    date: '2026-09-21',
    notes: {
      en: [
        'The side navigation is icons only. Beside the picture there was never room for the words, so they were being cut off mid-name; the bar along the bottom, which has the whole width, keeps its labels.',
        'The playback controls now fit the panel they are in. They were sized against the whole window rather than the box around them, so on a narrow panel the rightmost controls ran off the edge instead of stepping aside.',
      ],
      it: [
        'La navigazione laterale \u00e8 a sole icone. Di fianco all\u2019immagine lo spazio per le parole non c\u2019\u00e8 mai stato, e i nomi venivano tagliati a met\u00e0; la barra in basso, che ha tutta la larghezza, mantiene le sue etichette.',
        'I comandi di riproduzione ora stanno nel pannello che li contiene. Erano dimensionati sull\u2019intera finestra invece che sul riquadro attorno a loro, quindi su un pannello stretto quelli a destra uscivano dal bordo invece di farsi da parte.',
      ],
    },
  },
  {
    version: '1.0.520',
    date: '2026-09-21',
    notes: {
      en: [
        'Settings templates now keep themselves up to date. Save one from the device you set up the way you like, mark that device as the one that keeps it current, and any other device can follow it \u2014 it takes the newest version on its own, including a template someone else in the house made. A following device is read-only on the shared settings: the template wins.',
        'The rows that only mean something on a phone or tablet \u2014 build number, runtime, running bundle \u2014 are no longer shown in the desktop app, where there is no native build behind them.',
      ],
      it: [
        'I template delle impostazioni ora si mantengono aggiornati da soli. Salvane uno dal dispositivo che hai configurato come vuoi, segna quel dispositivo come quello che lo tiene aggiornato, e qualunque altro pu\u00f2 seguirlo \u2014 prende l\u2019ultima versione da solo, anche un template fatto da un\u2019altra persona di casa. Un dispositivo che segue \u00e8 in sola lettura sulle impostazioni condivise: vince il template.',
        'Le righe che hanno senso solo su telefono o tablet \u2014 numero di build, runtime, bundle in esecuzione \u2014 non compaiono pi\u00f9 nell\u2019app desktop, dove non c\u2019\u00e8 una build nativa dietro.',
      ],
    },
  },
  {
    version: '1.0.518',
    date: '2026-09-21',
    notes: {
      en: [
        'A camera that simply has no clips of a kind no longer looks broken. HomeKit clips were showing as a failure with a retry button on cameras HomeKit has never recorded \u2014 which retrying could never fix. The source already explains itself, and the app now shows that explanation instead of an error. A real fault still shows as a fault.',
      ],
      it: [
        'Una camera che semplicemente non ha clip di un certo tipo non sembra pi\u00f9 rotta. Le clip HomeKit comparivano come errore con un pulsante Riprova su camere che HomeKit non ha mai registrato \u2014 e riprovare non poteva cambiarlo. La sorgente si spiega gi\u00e0 da s\u00e9, e ora l\u2019app mostra quella spiegazione invece di un errore. Un guasto vero continua a comparire come guasto.',
      ],
    },
  },
  {
    version: '1.0.517',
    date: '2026-09-21',
    notes: {
      en: [
        'A clip from the camera now plays in the camera\u2019s own picture, not in a panel on top of it. It is the same player and the same connection the live view and the recorded timeline already use \u2014 so the controls under it are its controls, and going live leaves the clip. A clip that is only ever a link still opens in its own panel, because there is nothing for the player to fetch.',
      ],
      it: [
        'Una clip della camera ora si riproduce nell\u2019immagine della camera stessa, non in un pannello sopra. \u00c8 lo stesso player e la stessa connessione che gi\u00e0 usano la diretta e la timeline registrata \u2014 quindi i comandi sotto sono i suoi comandi, e tornare in diretta esce dalla clip. Una clip che \u00e8 solo un collegamento continua ad aprirsi nel suo pannello, perch\u00e9 non c\u2019\u00e8 nulla che il player possa scaricare.',
      ],
    },
  },
  {
    version: '1.0.516',
    date: '2026-09-21',
    notes: {
      en: [
        'The clip list no longer disappears while it is loading. Scrolling could take the list off the screen and leave a loading message in its place — the rows were being dropped whenever anything upstream flickered, not only when a new window was being read. What is on screen now stays on screen until there is an answer to replace it, and a list that is genuinely empty still says so.',
      ],
      it: [
        'L’elenco delle clip non sparisce più mentre carica. Scorrendo poteva togliere la lista dallo schermo lasciando al suo posto un messaggio di caricamento — le righe venivano buttate a ogni sfarfallio a monte, non solo quando si leggeva una finestra nuova. Ora ciò che è a schermo ci resta finché non arriva una risposta che lo sostituisca, e un elenco davvero vuoto continua a dirlo.',
      ],
    },
  },
  {
    version: '1.0.515',
    date: '2026-09-21',
    notes: {
      en: [
        'Clip thumbnails appear straight away. The hub already held a finished picture for almost every clip — 275 of 300 on one camera — and the app ignored it, asking the camera to cut a fresh one out of the video file instead, one at a time, in a queue. It now uses the picture that already exists and only asks for one to be made when there genuinely is none.',
      ],
      it: [
        'Le miniature delle clip compaiono subito. L’hub aveva già pronta l’immagine per quasi ogni clip — 275 su 300 di una camera — e l’app la ignorava, chiedendo invece alla camera di ritagliarne una nuova dal file video, una alla volta, in coda. Ora usa l’immagine che esiste già e ne fa produrre una solo quando davvero non c’è.',
      ],
    },
  },
  {
    version: '1.0.514',
    date: '2026-09-21',
    notes: {
      en: [
        'Scrolling the clip list no longer sticks on loading. Reaching the oldest end buys another day of history, and the list was buying one from a scroll it had caused itself: a wider window has no cards yet, an empty body collapses, and collapsing snaps the position \u2014 which counted as reaching the end again. Measured at twenty-nine days bought with no finger on the screen. A day of history is now bought by a touch.',
        'A clip\u2019s still stays once it has arrived. The list only keeps the tiles near what you are looking at, so an ordinary scroll was throwing away pictures the camera had already been asked for, and asking again put them back at the end of the queue \u2014 the camera makes one at a time. They are now kept across scrolling, leaving the list and coming back.',
      ],
      it: [
        'Scorrendo l\u2019elenco delle clip non resta pi\u00f9 bloccato sul caricamento. Arrivare in fondo compra un altro giorno di storia, e l\u2019elenco se lo comprava da uno scorrimento causato da s\u00e9: una finestra pi\u00f9 larga non ha ancora schede, un corpo vuoto si accorcia, e accorciandosi fa scattare la posizione \u2014 che contava come essere di nuovo in fondo. Misurati ventinove giorni comprati senza un dito sullo schermo. Ora un giorno di storia si compra con un tocco.',
        'La miniatura di una clip resta, una volta arrivata. L\u2019elenco tiene montate solo le schede vicine a ci\u00f2 che guardi, quindi un normale scorrimento buttava via immagini gi\u00e0 chieste alla camera, e richiederle le rimetteva in fondo alla coda \u2014 la camera ne produce una alla volta. Ora si conservano scorrendo, uscendo dall\u2019elenco e tornandoci.',
      ],
    },
  },
  {
    version: '1.0.513',
    date: '2026-09-20',
    notes: {
      en: [
        'Fixes a camera becoming unusable after opening a clip \u2014 continuous vibration and a frozen timeline. Two separate loops caused it. The timeline asks to return to live whenever its list sits at the newest end, and it stops asking once it gets there; the clip mode added yesterday could not be left that way, so the request repeated for ever and each repeat buzzed. It showed up on a sleeping battery camera with few clips, whose short list sits at that end permanently, and never on a mains camera with hundreds. The clip no longer takes over the camera\u2019s frame at all, which removes the cause rather than muting it.',
        'A clip tile\u2019s still now arrives instead of staying blank. The camera mints one still at a time, so on a page of sixty most requests are told to come back \u2014 and the app was treating that like a refusal. It now waits and asks again, spread out so the tiles do not collide, and gives up with a reason rather than silently.',
      ],
      it: [
        'Corregge una camera che diventava inutilizzabile dopo l\u2019apertura di una clip \u2014 vibrazione continua e timeline bloccata. Le cause erano due cicli distinti. La timeline chiede di tornare al live ogni volta che la sua lista \u00e8 sull\u2019estremo pi\u00f9 recente, e smette di chiederlo una volta arrivata; la modalit\u00e0 clip introdotta ieri non poteva essere abbandonata in quel modo, quindi la richiesta si ripeteva all\u2019infinito e ogni ripetizione vibrava. Si vedeva su una camera a batteria addormentata con poche clip, la cui lista corta sta sempre su quell\u2019estremo, e mai su una camera a rete con centinaia. La clip non occupa pi\u00f9 il riquadro della camera, il che elimina la causa invece di zittirla.',
        'La miniatura di una clip ora arriva invece di restare vuota. La camera ne produce una alla volta, quindi su una pagina da sessanta la maggior parte delle richieste riceve un \u201ctorna fra poco\u201d \u2014 e l\u2019app lo trattava come un rifiuto. Ora aspetta e richiede, distanziando i tentativi perch\u00e9 non si scontrino, e si arrende dicendo il motivo invece che in silenzio.',
      ],
    },
  },
  {
    version: '1.0.512',
    date: '2026-09-20',
    notes: {
      en: [
        'A camera\u2019s own clip now plays in the camera\u2019s own frame instead of a separate window, and repeats. While it does, the timeline\u2019s transport, heatmap and position line are gone \u2014 there is nothing for them to point at, and an empty scrubber still takes a drag that seeks the wrong footage. Arrows step to the previous and next clip, skipping any the camera cannot serve, and closing puts the frame back on exactly what it was showing rather than jumping to live \u2014 which on a battery camera would be a wake nobody asked for. A clip still being recorded plays once and says why it does not repeat: its end time is a guess the camera has not updated yet.',
        'Each clip tile has a save control where the cluster magnifier normally sits. It asks for the full-size copy, because that is the one worth keeping \u2014 the opposite of what the frame plays, which is deliberately the small one. A clip the camera cannot serve shows the control disabled with the camera\u2019s own reason rather than hiding it.',
      ],
      it: [
        'Una clip della camera ora si riproduce nel riquadro della camera stessa invece che in una finestra separata, e si ripete. Mentre gira, il trasporto della timeline, la mappa di densit\u00e0 e la linea di posizione spariscono: non hanno niente da indicare, e una barra vuota accetta comunque un trascinamento che cerca nel materiale sbagliato. Le frecce passano alla clip precedente e successiva saltando quelle che la camera non riesce a servire, e chiudendo il riquadro torna esattamente a ci\u00f2 che mostrava invece di saltare al live \u2014 che su una camera a batteria sarebbe un risveglio che nessuno ha chiesto. Una clip ancora in registrazione si riproduce una volta e dice perch\u00e9 non si ripete: la sua fine \u00e8 una stima che la camera non ha ancora aggiornato.',
        'Ogni riquadro di clip ha un comando di salvataggio dove di solito sta la lente del gruppo. Chiede la copia a piena dimensione, perch\u00e9 \u00e8 quella che vale la pena tenere \u2014 il contrario di quella che il riquadro riproduce, che \u00e8 deliberatamente la piccola. Una clip che la camera non riesce a servire mostra il comando disattivato con il motivo della camera, invece di nasconderlo.',
      ],
    },
  },
  {
    version: '1.0.511',
    date: '2026-09-20',
    notes: {
      en: [
        'Cameras that keep their own recordings \u2014 on an SD card, or on a Reolink hub \u2014 now show those clips in the app. Pick the source under Timeline \u2192 Clip source; the row only appears on a camera that actually has more than one. Tapping a clip plays the camera\u2019s own file, at the small copy rather than the one thirty times its size, in the same player a saved export opens in. Leaving the setting on Dominevo keeps the timeline exactly as it was.',
      ],
      it: [
        'Le camere che conservano registrazioni proprie \u2014 su scheda SD, o su un hub Reolink \u2014 ora mostrano quelle clip nell\u2019app. La sorgente si sceglie in Timeline \u2192 Sorgente clip, e la riga compare solo su una camera che ne ha davvero pi\u00f9 di una. Toccando una clip si riproduce il file della camera stessa, nella copia piccola invece di quella trenta volte pi\u00f9 pesante, nello stesso player con cui si apre un export salvato. Lasciando l\u2019impostazione su Dominevo la timeline resta esattamente com\u2019era.',
      ],
    },
  },
  {
    version: '1.0.510',
    date: '2026-09-20',
    notes: {
      en: [
        'A single camera\u2019s live view now recovers from a freeze on its own. A stream whose picture stops is not an errored stream \u2014 the connection stays up and the player still reports that it is playing \u2014 so every recovery path in the app slept through it, and pressing pause and then play was the only way out. That gesture worked because the session could always be rebuilt; what was missing was anything that decided to. The grid already healed itself this way; the single-camera view never did.',
        'Animal, vehicle and audio labels on the Events page are translated. The translations were never missing: the app asked each camera which classes it advertises and printed the raw English id whenever that list did not carry one \u2014 which happens whenever a camera has its animal or vehicle group switched off while older events still mention a dog, whenever that per-camera list is still loading, and for every raw label the audio classifier produces. A label now falls back to its family and, in the last resort, shows the original word rather than a blank.',
      ],
      it: [
        'La vista dal vivo di una singola camera ora riparte da sola quando si blocca. Uno stream la cui immagine si ferma non \u00e8 uno stream in errore \u2014 la connessione resta su e il player continua a dire che sta riproducendo \u2014 quindi tutti i percorsi di recupero dell\u2019app ci dormivano sopra, e premere pausa e poi play era l\u2019unico modo per uscirne. Quel gesto funzionava perch\u00e9 la sessione si poteva sempre ricostruire; mancava solo qualcuno che decidesse di farlo. La griglia si curava gi\u00e0 cos\u00ec, la vista a camera singola no.',
        'Le etichette di animali, veicoli e audio nella pagina Eventi sono tradotte. Le traduzioni non erano mai mancate: l\u2019app chiedeva a ogni camera quali classi dichiara e stampava l\u2019identificativo inglese grezzo ogni volta che quella lista non ne conteneva una \u2014 cosa che succede quando una camera ha il gruppo animali o veicoli spento mentre lo storico parla ancora di un cane, quando quella lista sta ancora caricando, e per ogni etichetta grezza prodotta dal classificatore audio. Ora un\u2019etichetta ripiega sulla sua famiglia e, in ultima istanza, mostra la parola originale invece del vuoto.',
      ],
    },
  },
  {
    version: '1.0.509',
    date: '2026-09-19',
    notes: {
      en: [
        'The timeline column on a tablet is wider, because its toolbar had stopped fitting: the row had wrapped onto a second line and the menu that opens from it was clipped by the column\u2019s edge. The second line was eating the space the timeline itself needs.',
      ],
      it: [
        'La colonna della timeline su tablet \u00e8 pi\u00f9 larga, perch\u00e9 la sua barra non ci stava pi\u00f9: la riga era andata a capo su due righe e il menu che si apre da l\u00ec veniva tagliato dal bordo della colonna. La seconda riga si mangiava lo spazio che serve alla timeline stessa.',
      ],
    },
  },
  {
    version: '1.0.508',
    date: '2026-09-19',
    notes: {
      en: [
        'The stream numbers on the camera card now actually arrive. They were being measured once a second and thrown away on the way in: the app checks incoming messages for a stats reply, and it was matching any message that merely mentioned stats \u2014 which every sample does. So the card said "no measurement yet" on every camera, permanently, while the data was arriving the whole time.',
      ],
      it: [
        'I numeri dello stream sulla scheda della telecamera adesso arrivano davvero. Venivano misurati una volta al secondo e buttati via all\u2019front door: l\u2019app controlla nei messaggi in arrivo se \u00e8 una risposta di statistiche, e accettava qualunque messaggio che nominasse le statistiche \u2014 cosa che ogni campione fa. Cos\u00ec la scheda diceva \u201cnessuna misura ancora\u201d su ogni telecamera, per sempre, mentre i dati arrivavano da subito.',
      ],
    },
  },
  {
    version: '1.0.507',
    date: '2026-09-19',
    notes: {
      en: [
        'A camera that reports neither a battery nor a link now gets a chart glyph of its own, which opens the same card and its stream numbers. Those cameras had no badge at all, so the card could not be opened on them — the permanently-powered, wired ones, which are exactly the cameras you are most likely to be investigating.',
      ],
      it: [
        'Una telecamera che non riporta n\u00e9 batteria n\u00e9 collegamento adesso ha un\u2019icona a grafico tutta sua, che apre la stessa scheda e i suoi numeri dello stream. Su quelle telecamere non c\u2019era nessuna icona, quindi la scheda non si poteva aprire \u2014 e sono le telecamere fisse alimentate, cio\u00e8 proprio quelle su cui \u00e8 pi\u00f9 probabile che tu stia indagando.',
      ],
    },
  },
  {
    version: '1.0.506',
    date: '2026-09-19',
    notes: {
      en: [
        'The stream numbers moved to where you can reach them. Tap the battery or link glyph on a camera and the card now also carries the stream: the verdict first — is a frozen picture the network or the decoder? — then the evidence. Frames decoded and whether they are still advancing, freezes and how long they lasted, key-frame requests, loss, latency and the connection path; and from the hub, which profile you are actually being served, whether that stream is native or transcoded here, which node ingests it, and why the quality ladder last moved. The pill on the picture stays as it is: on a phone the panel behind it could never be opened, because the app owns the touches over the player.',
      ],
      it: [
        'I numeri dello stream si sono spostati dove puoi raggiungerli. Tocca l\u2019icona della batteria o del collegamento su una telecamera e la scheda adesso porta anche lo stream: prima il verdetto \u2014 un\u2019immagine bloccata \u00e8 la rete o il decoder? \u2014 e poi le prove. Fotogrammi decodificati e se stanno ancora avanzando, blocchi e quanto sono durati, richieste di key frame, perdita, latenza e il percorso della connessione; e dall\u2019hub, quale profilo ti sta servendo davvero, se quello stream \u00e8 nativo o transcodificato qui, quale nodo lo ingerisce e perch\u00e9 la scala di qualit\u00e0 si \u00e8 mossa l\u2019ultima volta. La pastiglia sull\u2019immagine resta com\u2019\u00e8: sul telefono il pannello dietro non si poteva aprire, perch\u00e9 i tocchi sopra il player appartengono all\u2019app.',
      ],
    },
  },
  {
    version: '1.0.505',
    date: '2026-09-19',
    notes: {
      en: [
        'The stream stats are a real debug tool now, and they stay out of your way. A small pill above the controls carries the verdict, the resolution, the frame rate and the bitrate; tap it for the full panel. The panel answers the question that mattered and could not be answered before: when a picture freezes, is it the network or the decoder? It shows frames decoded, freezes and their duration, key-frame requests, retransmissions, jitter, loss and the ICE path on the client side — and, from the hub, which rung you are actually being served, whether that stream is native or transcoded, which node is ingesting it, and why the quality ladder last moved.',
      ],
      it: [
        'Le statistiche dello stream sono diventate uno strumento di debug vero, e stanno fuori dai piedi. Una pastiglia sopra i controlli porta il verdetto, la risoluzione, i fotogrammi al secondo e il bitrate; toccala per il pannello completo. Il pannello risponde alla domanda che contava e a cui non si poteva rispondere: quando l\u2019immagine si blocca, \u00e8 la rete o il decoder? Mostra i fotogrammi decodificati, i blocchi e quanto sono durati, le richieste di key frame, le ritrasmissioni, jitter, perdita e il percorso ICE lato client \u2014 e, dall\u2019hub, quale profilo ti sta servendo davvero, se quello stream \u00e8 nativo o transcodificato, quale nodo lo sta ingerendo e perch\u00e9 la scala di qualit\u00e0 si \u00e8 mossa l\u2019ultima volta.',
      ],
    },
  },
  {
    version: '1.0.504',
    date: '2026-09-17',
    notes: {
      en: [
        'The Home button on a PTZ camera now tells you when it cannot do anything. It used to send the camera to whichever preset happened to sit in the first slot — on these cameras that was “stanza”, “Credenza” and “Preset1”, nobody\u2019s idea of home — and when that slot was empty it failed in silence. The hub now asks which preset you chose as home, refuses rather than guessing, and the app shows you the refusal instead of swallowing it. Pick one under PTZ settings.',
      ],
      it: [
        'Il pulsante Home su una telecamera PTZ ora ti dice quando non pu\u00f2 fare niente. Prima mandava la telecamera al preset che si trovava nel primo posto \u2014 su queste telecamere erano \u201cstanza\u201d, \u201cCredenza\u201d e \u201cPreset1\u201d, che home non sono \u2014 e quando quel posto era vuoto falliva in silenzio. Adesso l\u2019hub chiede quale preset hai scelto come home, rifiuta invece di indovinare, e l\u2019app ti mostra il rifiuto invece di ingoiarlo. Scegline uno nelle impostazioni PTZ.',
      ],
    },
  },
  {
    version: '1.0.503',
    date: '2026-09-16',
    notes: {
      en: [
        'Pages with camera tiles scroll again on a phone. A tile claimed every touch that landed on it — and on a phone a tile is most of the screen — then did nothing with it, because dragging only pans a tile you have already zoomed into. Now the gesture is yours until you zoom in; pinch and double-tap are unchanged.',
      ],
      it: [
        'Le pagine con i riquadri delle telecamere tornano a scorrere sul telefono. Un riquadro si prendeva ogni tocco che ci finiva sopra — e sul telefono un riquadro e\u2019 quasi tutto lo schermo — e poi non ne faceva niente, perche\u2019 trascinare sposta solo un riquadro in cui hai gia\u2019 zoomato. Ora il gesto resta tuo finche\u2019 non zoomi; pinch e doppio tocco invariati.',
      ],
    },
  },
  {
    version: '1.0.502',
    date: '2026-09-16',
    notes: {
      en: [
        'Zones, above the places: a part of the home that holds several rooms — “Night zone” for the bedrooms. They come first in the filter strip, with their own icon, because it is the coarser question: asking for upstairs should not mean pressing four rooms. Create them on the hub, under Locations.',
        'A camera still belongs to exactly one place, and a place to at most one zone. Nothing about your cameras changed to make this work.',
        'The drawn zones in the rule editor are now called detection zones, which is what they are — so the word is free for the rooms of your home.',
      ],
      it: [
        'Le zone, sopra i luoghi: una parte della casa che tiene più stanze — “Night zone” per le bedrooms. Vengono per prime nella striscia dei filtri, con la loro icona, perché sono la domanda più grossa: chiedere il piano di sopra non deve voler dire premere quattro stanze. Si creano sull’hub, sotto Locations.',
        'Una telecamera resta in un solo luogo, e un luogo in al massimo una zona. Non è cambiato nulla sulle tue telecamere perché questo funzionasse.',
        'Le zone disegnate nell’editor delle regole ora si chiamano zone di rilevamento, che è quello che sono — così la parola resta libera per le stanze di casa.',
      ],
    },
  },
  {
    version: '1.0.501',
    date: '2026-09-16',
    notes: {
      en: [
        'Choosing a place that has nothing in it no longer takes the page away. Pressing Favourites with nothing starred replaced the reel, the selector and the cameras with “no cameras configured” — and took away the control that would have undone it. The reel and the strip stay put; only the list below says it is empty.',
        'The location chips are the size of chips again, and Favourites is in your language.',
      ],
      it: [
        'Scegliere un luogo vuoto non porta più via la pagina. Premere Preferite senza averne sostituiva reel, selettore e camere con “nessuna camera configurata” — e toglieva proprio il comando per tornare indietro. Reel e striscia restano al loro posto; è la lista sotto a dire che è vuota.',
        'I chip dei luoghi sono tornati alti quanto un chip, e Preferite è nella tua lingua.',
      ],
    },
  },
  {
    version: '1.0.500',
    date: '2026-09-16',
    notes: {
      en: [
        'The camera list has a location strip, between the reel and the cameras. Favourites first — with a count, because an empty shortlist is worth knowing before you press into it — then “All”, then every place your cameras actually name. Pressing the place you are already in takes you back out, so a room whose cameras are all offline is never a dead end.',
        'A heart on each camera, top left. Favourites live in your profile and travel with it: share the profile and they go too. They are yours alone otherwise.',
        'A place can carry its own icon, chosen in the hub. A room nobody gave one to shows no icon at all rather than a default — “nobody chose” and “the pin was chosen” are different things.',
      ],
      it: [
        'La lista camere ha una striscia dei luoghi, fra il reel e le camere. Prima le Preferite — col conteggio, perché una lista corta vuota è meglio saperlo prima di entrarci — poi “Tutte”, poi ogni luogo che le tue camere hanno davvero. Premere il luogo in cui sei già ti riporta indietro, così una stanza con tutte le camere offline non è mai un vicolo cieco.',
        'Un cuore su ogni camera, in alto a sinistra. Le preferite stanno nel tuo profilo e viaggiano con lui: condividi il profilo e vanno con quello. Per il resto sono solo tue.',
        'Un luogo può avere la sua icona, scelta sull’hub. Una stanza a cui nessuno l’ha data non disegna nessuna icona invece di una di default — “nessuno ha scelto” e “ha scelto il pin” sono due cose diverse.',
      ],
    },
  },
  {
    version: '1.0.499',
    date: '2026-09-15',
    notes: {
      en: [
        'The debug reasons are the ones you actually use. Nine of them, in your order — the old list had been inferred from a reading of eleven real notes; this one was dictated by the person who reviews with it. “No crop” is gone: a crop that is WRONG and a crop that is ABSENT are two different findings, and one checkbox was blurring them.',
        'A track’s media strip can now show “Gate crop” — the pixels the confirmation gate judged, kept when it refused to confirm a birth. It exists to be argued with: it is the only thing that can say whether the detector was right to drop a sighting.',
      ],
      it: [
        'Le reason di debug sono quelle che usi davvero. Nove, nel tuo ordine — la lista precedente era stata dedotta da una lettura di undici note reali; questa l’ha dettata chi ci rivede. È sparito “nessun ritaglio”: un crop SBAGLIATO e un crop ASSENTE sono due reperti diversi, e una casella sola li confondeva.',
        'La striscia media di una traccia può ora mostrare “Gate crop” — i pixel su cui il confirmation gate ha deciso, tenuti quando ha rifiutato di confermare una nascita. Serve per poterlo contestare: è l’unica cosa che dice se il detector avesse ragione a scartare un avvistamento.',
      ],
    },
  },
  {
    version: '1.0.498',
    date: '2026-09-15',
    notes: {
      en: [
        'The “?” on an events card really does open the assignment now. It was made a button last time and still could not be tapped: it sits in the caption row, which is deliberately transparent to touches so the labels never swallow the card’s own open — and the button inherited that.',
        'Audio on open is no longer one answer for every camera. Alongside “always on” and “always off” there is now “as you left it”, which is the new default: each camera opens the way you last left it, and a camera you have never chosen on opens silent.',
      ],
      it: [
        'Il “?” su una card degli eventi ora apre davvero l’assegnazione. L’ultima volta era diventato un pulsante e restava comunque intoccabile: sta nella riga delle etichette, che è trasparente ai tocchi apposta perché le etichette non si mangino l’apertura della card — e il pulsante ereditava quella trasparenza.',
        'L’audio all’apertura non è più una risposta sola per tutte le camere. Accanto a “sempre acceso” e “sempre spento” c’è ora “come l’hai lasciato”, che è il nuovo default: ogni camera si apre com’era l’ultima volta, e una camera su cui non hai mai scelto si apre muta.',
      ],
    },
  },
  {
    version: '1.0.497',
    date: '2026-09-14',
    notes: {
      en: [
        'You can add a linked device from the camera’s own panel, not only from the cameras list. The panel showed you what was linked and gave you nowhere to add one, so the answer was to leave the camera you were looking at.',
        'The keyboard no longer covers the device picker while you search it. And tapping outside now closes the keyboard first, so a search you were half way through is not thrown away with it.',
      ],
      it: [
        'Puoi aggiungere un dispositivo collegato dal pannello della camera stessa, non solo dalla lista camere. Il pannello ti mostrava cosa era collegato e non ti dava dove aggiungerne uno, quindi la risposta era uscire dalla camera che stavi guardando.',
        'La tastiera non copre più il selettore dei dispositivi mentre lo cerchi. E il tocco fuori ora chiude prima la tastiera, così una ricerca lasciata a metà non se ne va con lei.',
      ],
    },
  },
  {
    version: '1.0.496',
    date: '2026-09-14',
    notes: {
      en: [
        'The “?” on an events card now opens the assignment. It was a label that said a face was waiting for a name and did nothing when you tapped it — so you opened the card and looked for the assignment again, answering a question you had already asked.',
        'A group now shows its PATH: what each of its subjects did, drawn on the picture they were in together, one colour each. Every member already had its own crop in the group; what was missing was where they went.',
      ],
      it: [
        'Il “?” su una card degli eventi ora apre l’assegnazione. Era un’etichetta che diceva che un volto aspettava un nome e non faceva niente al tocco — così aprivi la card e ricercavi l’assegnazione, rispondendo a una domanda che avevi già fatto.',
        'Un gruppo ora mostra il suo PERCORSO: cosa ha fatto ognuno dei suoi soggetti, disegnato sull’immagine in cui erano insieme, un colore per ciascuno. Ogni membro aveva già il suo ritaglio nel gruppo; mancava dove sono andati.',
      ],
    },
  },
  {
    version: '1.0.495',
    date: '2026-09-13',
    notes: {
      en: [
        'Groups with no camera filter now list every camera. Leaving the camera chip untouched means "all of them" here, and it meant "none of them" to the hub — so the gallery came back empty on a system full of groups.',
      ],
      it: [
        'I gruppi senza filtro camera ora elencano tutte le telecamere. Non toccare il chip delle camere qui significa “tutte”, e per l’hub significava “nessuna” — così la galleria tornava vuota su un sistema pieno di gruppi.',
      ],
    },
  },
  {
    version: '1.0.494',
    date: '2026-09-13',
    notes: {
      en: [
        'Administrators can link devices to a camera from the phone \u2014 a doorbell, a sensor, a light \u2014 in the same list the pencil arranges. The picker suggests the devices in that camera’s own room first, and nothing is linked until you pick it.',
      ],
      it: [
        'Gli amministratori possono collegare device a una telecamera dal telefono \u2014 un campanello, un sensore, una luce \u2014 nella stessa lista che la matita riordina. Il selettore suggerisce per primi i device della stanza di quella telecamera, e niente viene collegato finch\u00e9 non lo scegli tu.',
      ],
    },
  },
  {
    version: '1.0.493',
    date: '2026-09-13',
    notes: {
      en: [
        'You can arrange the camera list by hand. A small pencil in the corner turns the list into edit mode, you drag the rows, and a tick saves. Nothing is draggable until you ask \u2014 no more reordering a camera by accident \u2014 and cancelling puts back exactly the order you started with, not the last one saved.',
        'The arrangement is yours and stays on this device. A camera added on the hub appears at the end rather than somewhere unpredictable, and an order can move a camera but can never hide one.',
      ],
      it: [
        'Puoi sistemare la lista delle telecamere a mano. Una piccola matita nell’angolo mette la lista in modifica, trascini le righe, e la spunta salva. Niente \u00e8 trascinabile finch\u00e9 non lo chiedi \u2014 niente più riordini per sbaglio \u2014 e annullare rimette esattamente l’ordine da cui eri partito, non l’ultimo salvato.',
        'La disposizione \u00e8 tua e resta su questo dispositivo. Una telecamera aggiunta sull’hub compare in fondo invece che in un punto imprevedibile, e un ordine pu\u00f2 spostare una telecamera ma non pu\u00f2 mai nasconderla.',
      ],
    },
  },
  {
    version: '1.0.492',
    date: '2026-09-13',
    notes: {
      en: [
        'Three pages can now list GROUPS instead of subjects: the camera timeline, the reel on the cameras page, and the Events gallery. A family walking in together is one entry with several pictures, not four cards. Each page has its OWN switch and each one starts on subjects \u2014 nothing changes until you ask it to, and you can always switch back from the page itself.',
        'A group card shows what the group was made of \u2014 two people and a dog \u2014 and a Live chip while the session is still running. Opening it lists the members, each one linking to its own track.',
        'The reel draws groups as their own strip, with several images per entry and no clustering: two sessions seconds apart are two things that happened, and the old grouping used to swallow one of them.',
        'Filtering understands groups. Picking Dog now finds the arrivals that HAD a dog with them, including the group of four people \u2014 the filter asks about the members, and it runs on the hub rather than on your phone.',
      ],
      it: [
        'Tre pagine possono ora elencare i GRUPPI invece dei soggetti: la timeline della telecamera, il reel nella pagina telecamere e la galleria Eventi. Una famiglia che entra insieme \u00e8 una voce sola con più immagini, non quattro schede. Ogni pagina ha il SUO interruttore e parte dai soggetti \u2014 non cambia nulla finch\u00e9 non lo chiedi tu, e si torna indietro dalla pagina stessa.',
        'La scheda di un gruppo dice di cosa era fatto \u2014 due persone e un cane \u2014 e porta la pastiglia Live finch\u00e9 la sessione \u00e8 in corso. Aprendola trovi i membri, ognuno con il link alla sua traccia.',
        'Nel reel i gruppi hanno una striscia propria, con più immagini per voce e senza raggruppamento: due sessioni a pochi secondi di distanza sono due cose successe, e il vecchio accorpamento se ne mangiava una.',
        'Il filtro capisce i gruppi. Scegliere Cane ora trova gli arrivi che AVEVANO un cane con loro, compreso il gruppo di quattro persone \u2014 il filtro chiede dei membri, e gira sull’hub invece che sul telefono.',
      ],
    },
  },
  {
    version: '1.0.491',
    date: '2026-09-13',
    notes: {
      en: [
        'The movable window now carries the stream’s own controls: audio, talk-back, picture-in-picture, and a button that opens that camera full-screen. They are the same controls as the single-camera screen \u2014 the same code, so they cannot drift apart.',
        'The resize corner wore the FULLSCREEN icon, so the grip was signing the wrong action. It now looks like every other control in the app.',
        'The heatmap in that window only ever drew recordings. Motion and audio were never missing from the hub \u2014 the window was handing the bar an empty list. Both lanes are there now. Detections are deliberately still absent: loading them costs a few hundred kilobytes, which a floating panel over a live stream should not spend.',
        'Exports and the hub’s own files are ONE section, now called Media. An export finally has a detail view and plays in the app instead of only downloading, and the filter is the one from Events \u2014 a chip per facet that says what it is narrowing, instead of a pill that only counted.',
        'You can delete what the hub produced. Until now a timelapse could only be waited out. A video takes its preview still with it, so one card frees both files.',
        'The timeline can show GROUPS instead of subjects: a family arriving together is one card, not three. Off by default \u2014 turn it on in the timeline filters or in Settings. A session still in progress is listed with a Live chip rather than hidden.',
      ],
      it: [
        'La finestra mobile ora porta i comandi dello stream: audio, microfono, picture-in-picture e un pulsante che apre quella telecamera a schermo intero. Sono gli STESSI comandi della schermata singola \u2014 lo stesso codice, quindi non possono divergere.',
        'L’angolo di ridimensionamento portava l’icona dello SCHERMO INTERO: la presa firmava l’azione sbagliata. Ora ha l’aspetto di ogni altro comando dell’app.',
        'La heatmap in quella finestra disegnava solo le registrazioni. Movimento e audio non sono mai mancati dall’hub \u2014 era la finestra a passare alla barra una lista vuota. Ora ci sono entrambi. Le rilevazioni restano fuori di proposito: caricarle costa qualche centinaio di kilobyte, che un pannello sopra uno stream dal vivo non deve spendere.',
        'Gli export e i file prodotti dall’hub sono UNA sezione sola, che ora si chiama Media. Un export ha finalmente una scheda e si riproduce dentro l’app invece di poter solo essere scaricato, e il filtro \u00e8 quello di Eventi \u2014 una pastiglia per faceta che dice cosa sta restringendo, invece di una che contava e basta.',
        'Puoi cancellare quello che ha prodotto l’hub. Fino a ora un timelapse si poteva solo aspettare. Un video porta via anche la sua anteprima, quindi una card libera due file.',
        'La timeline pu\u00f2 mostrare i GRUPPI invece dei soggetti: una famiglia che arriva insieme \u00e8 una card, non tre. Spento di default \u2014 si accende dai filtri della timeline o dalle Impostazioni. Una sessione ancora in corso viene elencata con la pastiglia Live, non nascosta.',
      ],
    },
  },
  {
    version: '1.0.490',
    date: '2026-09-13',
    notes: {
      en: [
        'The movable window resizes properly now. The handle always worked \u2014 the sizes behind it did not: all three snaps came out the same box on a phone, so dragging changed nothing. The grip is finger-sized and no longer shares its corner with the playback controls.',
        'The playback bar inside that window fits the width it is given. It was drawing a full-width bar into a small window with nothing to wrap into, which is why LIVE broke onto two lines and buttons landed on top of each other.',
        'Event thumbnails stop failing to warm. The list was pre-fetching them with the wrong kind of id \u2014 an event’s, where a track’s was needed \u2014 so every pre-fetch missed and the picture had to be fetched again when the card appeared.',
        'Picture-in-picture on app close is gone. It was granted by the system and lost 176 ms later, every time: Apple only starts picture-in-picture in response to something you do, and an app closing is not that. The button on the player still works and survives closing the app.',
      ],
      it: [
        'La finestra mobile ora si ridimensiona davvero. La maniglia ha sempre funzionato \u2014 erano le misure dietro a non funzionare: su telefono tutte e tre le taglie davano la stessa identica finestra, quindi trascinare non cambiava nulla. L’angolo di presa \u00e8 dimensionato per un dito e non se lo contende più con i comandi di riproduzione.',
        'La barra di riproduzione dentro quella finestra si adatta alla larghezza che ha. Prima disegnava una barra intera dentro una finestra piccola senza spazio in cui andare a capo: per questo LIVE finiva su due righe e i pulsanti si sovrapponevano.',
        'Le miniature degli eventi smettono di fallire il precaricamento. La lista le chiedeva con il tipo di id sbagliato \u2014 quello dell’evento invece che quello della traccia \u2014 quindi ogni precaricamento mancava e l’immagine andava richiesta da capo quando la card compariva.',
        'Il picture-in-picture alla chiusura dell’app non c’\u00e8 più. Il sistema lo concedeva e lo perdeva 176 ms dopo, ogni volta: Apple avvia il picture-in-picture solo in risposta a qualcosa che fai tu, e chiudere l’app non lo \u00e8. Il pulsante sul player continua a funzionare e sopravvive alla chiusura.',
      ],
    },
  },
  {
    version: '1.0.489',
    date: '2026-09-13',
    notes: {
      en: [
        'Review: deleting a sample from a person now actually deletes it. The request was never leaving the app — it was looked up in a way that can never find it, so nothing happened and nothing said so.',
        'Review: you can delete parked faces you do not want to keep, and create a new person without leaving the page. Picking a person is a searchable list instead of a row of chips that grew with your gallery.',
        'Review: the similar-groups button kept going quiet after the first pass. It was comparing faces over a wide window and then only showing groups that fell inside a much narrower one, so the matches sitting just outside vanished. One window now — and the button no longer claims a number.',
        'The movable player lost its padlock: it came along with the shared playback bar and did nothing there but swallow your taps.',
        'Opening a camera full-screen now closes the movable window if it was showing that same camera, instead of leaving two pictures of it.',
      ],
      it: [
        'Review: cancellare un campione da una persona ora lo cancella davvero. La richiesta non usciva nemmeno dall’app \u2014 veniva cercata in un modo che non pu\u00f2 trovarla, quindi non succedeva nulla e nulla lo diceva.',
        'Review: puoi cancellare le facce parcheggiate che non vuoi tenere, e creare una nuova persona senza uscire dalla pagina. Scegliere una persona ora \u00e8 una lista con ricerca invece di una fila di pastiglie che cresceva con la tua galleria.',
        'Review: il pulsante dei gruppi simili ammutoliva dopo il primo giro. Confrontava le facce su una finestra ampia e poi mostrava solo i gruppi che cadevano dentro una molto più stretta, quindi le somiglianze appena fuori sparivano. Ora la finestra \u00e8 una sola \u2014 e il pulsante non promette più un numero.',
        'Il player mobile ha perso il lucchetto: arrivava insieme alla barra di riproduzione condivisa e lì non faceva altro che ingoiare i tuoi tocchi.',
        'Aprire una telecamera a schermo intero ora chiude la finestra mobile se mostrava quella stessa telecamera, invece di lasciarne due immagini.',
      ],
    },
  },
  {
    version: '1.0.488',
    date: '2026-09-13',
    notes: {
      en: [
        'The movable player works on the phone now, not only on tablets and wide windows. A button on each camera card summons it without leaving the list, and its title is the CAMERA’s name \u2014 it used to say "Playback", which cannot tell two open windows apart.',
        'The downward swipe on a camera changed hands: one finger goes back, two fingers hand the camera to the movable player and go back. Picture-in-picture is no longer a gesture at all \u2014 it now happens by itself when you close the app on a single camera, because that is the moment your hands are busy pressing Home. There is a switch for it under Stream.',
        'Audio is on when you open a camera. It used to open muted until you found the button.',
        'Settings were reorganised: General (theme, language, press feedback) sits right under Server, the event-vibration switches are gone, and on a tablet or a desktop window the sections lay out in two or three columns instead of one long scroll.',
      ],
      it: [
        'Il player mobile ora funziona anche sul telefono, non solo su tablet e finestre larghe. Un pulsante su ogni scheda telecamera lo apre senza uscire dalla lista, e il titolo \u00e8 il nome della TELECAMERA \u2014 prima diceva "Riproduzione", che non distingue due finestre aperte.',
        'Lo scorrimento verso il basso su una telecamera cambia mano: un dito torna indietro, due dita passano la telecamera al player mobile e tornano indietro. Il picture-in-picture non \u00e8 più un gesto \u2014 ora parte da solo quando chiudi l’app su una singola telecamera, perch\u00e9 quello \u00e8 il momento in cui le mani sono occupate a premere Home. C’\u00e8 un interruttore sotto Streaming.',
        'L’audio \u00e8 attivo quando apri una telecamera. Prima si apriva muta finch\u00e9 non trovavi il pulsante.',
        'Impostazioni riorganizzate: Generale (tema, lingua, vibrazione alla pressione) sta subito sotto Server, gli interruttori di vibrazione sugli eventi sono spariti, e su tablet o finestra desktop le sezioni si dispongono su due o tre colonne invece di una lista lunga.',
      ],
    },
  },
  {
    version: '1.0.487',
    date: '2026-09-13',
    notes: {
      en: [
        'Thumbnails and track media are back. A media file used to be addressed by a composite key that embedded a foreign id, and once every event table got its own numbering those keys started naming the wrong row — a night shot could answer for a different camera. The hub now addresses a media file by its own id, and asks for "the best picture of this track" as its own question. The app had been left on the old address, so every thumbnail it asked for came back missing: the track detail opened empty and the timeline drew nothing.',
        'Playback got a player you can move. Open a recording from anywhere and it keeps playing in a window you can drag and resize, and it survives you navigating elsewhere in the app.',
        'The camera reel lights up when something happens — motion and audio, on by default, with a settings panel to choose what counts. Tapping a camera in the reel now swaps it in place instead of reloading the page, and if you are in playback the new camera opens at the same instant you were watching, not at its own live edge.',
      ],
      it: [
        'Le miniature e i media delle tracce sono tornati. Un file media veniva indirizzato con una chiave composta che conteneva un id altrui, e da quando ogni tabella di eventi ha una sua numerazione quelle chiavi hanno cominciato a nominare la riga sbagliata — uno scatto notturno poteva rispondere per un’altra telecamera. L’hub ora indirizza un media con il suo id, e chiede “la foto migliore di questa traccia” come domanda a sé. L’app era rimasta all’indirizzo vecchio, quindi ogni miniatura che chiedeva tornava mancante: il dettaglio della traccia si apriva vuoto e la timeline non disegnava nulla.',
        'La riproduzione ha un player che puoi spostare. Apri una registrazione da qualsiasi punto e continua in una finestra che puoi trascinare e ridimensionare, e resta lì anche se navighi altrove nell’app.',
        'Il carosello delle telecamere si illumina quando succede qualcosa — movimento e audio, attivi di default, con un pannello per scegliere cosa conta. Toccare una telecamera nel carosello ora la scambia sul posto invece di ricaricare la pagina, e se sei in riproduzione la nuova telecamera si apre allo stesso istante che stavi guardando, non al suo live.',
      ],
    },
  },
  {
    version: '1.0.486',
    date: '2026-09-11',
    notes: {
      en: [
        'The camera timeline now opens on the last hour instead of the last three. Three hours was the density the timeline had always drawn, not a decision about what you want to see when you open a camera — it put whatever just happened in a third of the screen and made the rest yesterday’s scrolling.',
        'Event cards now sit ON the track they describe. The timeline runs newest at the top, so a track ends above and begins below — but the card was anchored by its top edge to the track’s beginning, which hung it under the event, over the minutes before anything happened. Now the card’s bottom edge is where the track starts, so the card covers the subject’s own passage and reading upward follows it.',
      ],
      it: [
        'La timeline della telecamera si apre sull’ultima ora invece che sulle ultime tre. Tre ore erano la densità che la timeline aveva sempre disegnato, non una scelta su cosa serve vedere aprendo una telecamera: mettevano quello appena successo in un terzo di schermo e rendevano il resto lo scroll di ieri.',
        'Le card degli eventi ora stanno SOPRA la traccia che descrivono. La timeline ha il più recente in alto, quindi una traccia finisce sopra e comincia sotto \u2014 ma la card era ancorata col bordo superiore all’inizio della traccia, il che la appendeva sotto l’evento, sui minuti in cui non era ancora successo nulla. Ora il bordo inferiore della card \u00e8 dove la traccia comincia, così la card copre il passaggio del soggetto e leggere verso l’alto lo segue.',
      ],
    },
  },
  {
    version: '1.0.485',
    date: '2026-09-11',
    notes: {
      en: [
        'The app now hangs up when you leave it, and calls back when you return. In the background the phone freezes the app and stops reading, but the connection stayed open — so the hub kept piling up messages for a listener that was asleep. One evening of that was 88 MB held on the hub for a phone nobody was holding. The app now closes the connection as it leaves and opens a new one as it comes back.',
        'Coming back is a normal thing, not a fault: no error, no "offline", nothing emptied. You see a brief "connecting" and the screen you left, and the app re-asks the hub for everything that can have changed while it was away — cameras, batteries, switches, who is in frame — so what you are looking at a second later is current rather than remembered.',
      ],
      it: [
        'L’app ora chiude la linea quando la lasci, e richiama quando torni. In background il telefono congela l’app e smette di leggere, ma la connessione restava aperta — così l’hub continuava ad accumulare messaggi per un ascoltatore che dormiva. Una sera così erano 88 MB tenuti sull’hub per un telefono che nessuno aveva in mano. Ora l’app chiude la connessione mentre esce e ne apre una nuova quando rientra.',
        'Il rientro è una cosa normale, non un guasto: nessun errore, nessun “offline”, niente che si svuota. Vedi un breve “connessione” e la schermata che avevi lasciato, e l’app richiede all’hub tutto quello che può essere cambiato mentre era via — telecamere, batterie, interruttori, chi è inquadrato — così quello che guardi un secondo dopo è attuale e non ricordato.',
      ],
    },
  },
  {
    version: '1.0.484',
    date: '2026-09-11',
    notes: {
      en: [
        'Pinch-to-zoom, the pan while zoomed and the PTZ joystick work again. The crash guard added in 1.0.479 wrapped every gesture handler, and the wrapped handlers were no longer compiled for the UI thread — so each gesture was caught and dropped on every frame instead of running. Nothing was lost on the hub: every dropped gesture was logged, which is how this was found.',
        'The camera timeline filter now lists every detection class that actually appears in the loaded window, even when the hub does not advertise it for that camera. A class you could see on the timeline but not tick in the filter was the hub describing the camera from a momentary status; the viewer no longer hides what it is showing.',
      ],
      it: [
        'Il pinch-to-zoom, lo spostamento da zoomato e il joystick PTZ funzionano di nuovo. La protezione anti-crash aggiunta nella 1.0.479 avvolgeva ogni gestore dei gesti, e i gestori avvolti non venivano più compilati per il thread UI — quindi ogni gesto veniva intercettato e scartato a ogni frame invece di eseguire. Sull’hub non è andato perso nulla: ogni gesto scartato è stato registrato, ed è così che è stato trovato.',
        'Il filtro della timeline della telecamera ora elenca ogni classe di rilevamento che compare davvero nella finestra caricata, anche quando l’hub non la dichiara per quella telecamera. Una classe che vedevi sulla timeline ma non potevi spuntare nel filtro era l’hub che descriveva la telecamera da uno stato momentaneo; il viewer non nasconde più ciò che sta mostrando.',
      ],
    },
  },
  {
    version: '1.0.483',
    date: '2026-09-10',
    notes: {
      en: [
        'On a tablet, turning from portrait to landscape puts the timeline back beside the picture. The app was reading its window size from a notification that sometimes arrived seconds late, or not at all, so it kept laying out for portrait inside a landscape screen until you killed it. It now reads the size of the view you are actually looking at.',
        'The camera reel under the player refreshes in turns instead of all at once. Every card used to ask the hub for a new frame in the same second, every fifteen seconds — thirty captures in a burst, and the slow cameras never made it in time. Now a quarter of the reel takes its turn on each poll, so each card refreshes about every twenty seconds and the hub is never asked for thirty frames at once.',
      ],
      it: [
        'Su tablet, ruotando da verticale a orizzontale la timeline torna accanto all’immagine. L’app leggeva la dimensione della finestra da una notifica che a volte arrivava con secondi di ritardo, o mai, e continuava a impaginare in verticale dentro uno schermo orizzontale finché non la chiudevi. Ora legge la dimensione della vista che stai davvero guardando.',
        'Il nastro delle telecamere sotto il player si aggiorna a turni invece che tutto insieme. Ogni scheda chiedeva all’hub un frame nuovo nello stesso secondo, ogni quindici secondi — trenta catture in raffica, e le telecamere lente non facevano mai in tempo. Ora a ogni giro tocca a un quarto del nastro, così ogni scheda si aggiorna circa ogni venti secondi e all’hub non vengono mai chiesti trenta frame in una volta.',
      ],
    },
  },
  {
    version: '1.0.482',
    date: '2026-09-10',
    notes: {
      en: [
        'When assigning a face fails, it now says why. The failure was caught and thrown away in eight different places \u2014 you saw "could not assign a face" and there was nothing, anywhere, to explain it. The reason is now recorded and reaches the hub, including the case where the server answers but assigns nothing.',
        'The app also stopped narrating itself. Four routine messages \u2014 one per camera tile, several times each \u2014 were more than half of everything it sent to the hub. They are still there in debug mode; what stays are the lines that report something going wrong.',
      ],
      it: [
        'Quando assegnare una faccia fallisce, ora dice perch\u00e9. L’errore veniva catturato e buttato via in otto punti diversi \u2014 tu vedevi \u201cimpossibile assegnare una faccia\u201d e non c’era nulla, da nessuna parte, che lo spiegasse. Ora il motivo viene registrato e arriva all’hub, compreso il caso in cui il server risponde ma non assegna niente.',
        'L’app ha anche smesso di raccontarsi. Quattro messaggi di routine \u2014 uno per riquadro di telecamera, più volte ciascuno \u2014 erano più della metà di tutto ci\u00f2 che spediva all’hub. Restano in modalità debug; quel che resta sempre sono le righe che segnalano qualcosa che non va.',
      ],
    },
  },
  {
    version: '1.0.481',
    date: '2026-09-10',
    notes: {
      en: [
        'Assigning faces no longer freezes the page. "Apply suggestions" writes one group per person, and each group used to wait for the whole gallery to be re-read before the next one started \u2014 six people meant dozens of round trips before you got the screen back. The gallery is now re-read once, when the last group is written. Assigning one face at a time waits only for the card you are looking at.',
        'Scrubbing the timeline had a pulse every 80 ms \u2014 twelve a second, which is a buzz and not detents. It is now paced to feel like clicks, and dragging is lighter for it.',
      ],
      it: [
        'Assegnare le facce non blocca più la pagina. "Applica suggerimenti" scrive un gruppo per persona, e ogni gruppo aspettava che l’intera galleria fosse riletta prima che partisse il successivo \u2014 sei persone significavano decine di andate e ritorni prima di riavere lo schermo. Ora la galleria si rilegge una volta sola, quando l’ultimo gruppo \u00e8 scritto. Assegnando una faccia per volta si aspetta soltanto la scheda che stai guardando.',
        'Lo scrub della timeline aveva una vibrazione ogni 80 ms \u2014 dodici al secondo, che \u00e8 un ronzio e non degli scatti. Ora \u00e8 cadenzata per sembrare clic, e trascinare \u00e8 più leggero.',
      ],
    },
  },
  {
    version: '1.0.480',
    date: '2026-09-10',
    notes: {
      en: [
        'The timeline’s audio bar shows the LEVEL now. It was showing how MANY audio events fell in each slot, painted on the same six-rung meter the live view uses for decibels \u2014 so fifty short clicks in a quiet hour lit every rung, whatever their volume. The hub now works out the average loudness of each slot and the bar draws that: a busy quiet hour reads quiet, one door slam reads loud. A slot with no audio at all draws nothing, because \u201cnothing was heard\u201d and \u201cnothing was measured\u201d are not the same thing.',
        'A gesture that fails no longer takes the app down with it. The joystick and the pinch-zoom ran code that, if it threw, closed the app outright \u2014 three crash reports came from exactly that. Now the gesture is simply dropped and the reason is sent back, so the next one can be fixed instead of guessed at.',
      ],
      it: [
        'La barra audio della timeline mostra finalmente il LIVELLO. Prima mostrava QUANTI eventi audio cadevano in ogni fascia, disegnati sullo stesso misuratore a sei tacche che la vista live usa per i decibel \u2014 così cinquanta clic brevi in un’ora tranquilla accendevano tutte le tacche, qualunque fosse il volume. Ora l’hub calcola la rumorosità media di ogni fascia e la barra disegna quella: un’ora tranquilla ma affollata resta bassa, una porta sbattuta si vede. Una fascia senza audio non disegna nulla, perch\u00e9 \u201cnon si \u00e8 sentito niente\u201d e \u201cnessuno ha misurato\u201d non sono la stessa cosa.',
        'Un gesto che va in errore non porta più giù l’app. Il joystick e lo zoom a pinch eseguivano codice che, se falliva, chiudeva l’app di netto \u2014 tre segnalazioni di crash venivano esattamente da lì. Ora il gesto viene semplicemente ignorato e il motivo viene rimandato indietro, così il prossimo si corregge invece di indovinarlo.',
      ],
    },
  },
  {
    version: '1.0.479',
    date: '2026-09-09',
    notes: {
      en: [
        'Pinch-zoom, second attempt. Yesterday’s fix stopped the box resizing under your fingers, and that turned out to be the wrong half: with the panel set to grow, the picture kept zooming and sliding for a third of a second AFTER you let go \u2014 worst at full zoom, where all of the growth was still pending. The panel now grows under your fingers again, but the player’s own frame never moves: the growth is folded into the zoom itself. Turn on debug mode and a pinch now writes one trace line you can send back.',
        'The app also says far less to the hub: two diagnostics were 72% of everything it shipped \u2014 one of them logged every camera tile twice more just for sitting still while its snapshot aged.',
      ],
      it: [
        'Zoom a pinch, secondo tentativo. La correzione di ieri ha tolto il riquadro che si ridimensionava sotto le dita, e si \u00e8 rivelata la metà sbagliata: col pannello impostato per crescere, l’immagine continuava a zoomare e scivolare per un terzo di secondo DOPO che avevi lasciato \u2014 peggio al massimo, dove restava pendente tutta la crescita. Ora il pannello cresce di nuovo sotto le dita, ma il frame del player non si muove mai: la crescita \u00e8 piegata dentro lo zoom stesso. Con la modalità debug accesa, una pinch scrive una riga di traccia da rimandare indietro.',
        'L’app dice anche molto meno all’hub: due diagnostiche facevano il 72% di tutto ci\u00f2 che spediva \u2014 una di queste rilogga ogni tessera due volte solo per essere rimasta ferma mentre lo snapshot invecchiava.',
      ],
    },
  },
  {
    version: '1.0.478',
    date: '2026-09-09',
    notes: {
      en: [
        'Pinch-zoom on the live view is smooth again. The picture box no longer resizes under your fingers frame by frame — it settles once, after you let go — the pan no longer springs back at the end of a gesture, and the double tap now runs on the UI thread instead of queueing behind the screen. The gesture feels slightly different on purpose: the panel grows after the pinch, not during it.',
      ],
      it: [
        'Lo zoom a pinch sulla vista live è di nuovo fluido. Il riquadro dell’immagine non si ridimensiona più sotto le dita frame per frame — si assesta una volta sola, dopo che hai lasciato — la panoramica non torna più indietro a fine gesto, e il doppio tap gira sul thread della UI invece di accodarsi dietro allo schermo. Il gesto si sente un po’ diverso di proposito: il pannello cresce dopo la pinch, non durante.',
      ],
    },
  },
  {
    version: '1.0.477',
    date: '2026-09-08',
    notes: {
      en: [
        'The debug note’s preset reasons now come from the notes actually written, not from guesswork: “track started late” leads, the thumbnail entry is reworded as “a better frame existed (face/plate)” — which is what gets typed by hand every time — and three reasons that were being typed out are now checkboxes: last frame before the first, two subjects in one track, and a two-wheeler whose rider is outside the keyframe.',
      ],
      it: [
        'Le ragioni preset della nota di debug ora vengono dalle note davvero scritte, non da supposizioni: “traccia partita in ritardo” è la prima, la voce sulla miniatura diventa “c’era un frame migliore (volto/targa)” — che è quello che viene digitato ogni volta — e tre ragioni che venivano scritte a mano sono ora caselle: ultimo frame prima del primo, due soggetti nella stessa traccia, e il conducente di un due ruote fuori dal keyframe.',
      ],
    },
  },
  {
    version: '1.0.476',
    date: '2026-09-08',
    notes: {
      en: [
        'Closing the keyboard in the note dialog is the keyboard’s own button now: on iOS a Done bar sits docked to it, drawn by the system above the keys, instead of a button crowding the card.',
      ],
      it: [
        'Chiudere la tastiera nel dialogo della nota ora è un pulsante della tastiera stessa: su iOS una barra Fatto le sta agganciata, disegnata dal sistema sopra i tasti, invece di un pulsante che toglie spazio alla scheda.',
      ],
    },
  },
  {
    version: '1.0.475',
    date: '2026-09-08',
    notes: {
      en: [
        'The note dialog was a trap with the keyboard up: its buttons sat behind it, a multiline field has no return key, and tapping outside threw the note away. The card now lifts above the keyboard, a tap outside closes the keyboard first, and there is a Close keyboard button while it is open.',
      ],
      it: [
        'Il dialogo della nota era una trappola con la tastiera aperta: i pulsanti restavano dietro, un campo multiriga non ha tasto invio, e toccare fuori buttava via la nota. Ora la scheda si solleva sopra la tastiera, un tocco fuori chiude prima la tastiera, e c’è un pulsante Chiudi tastiera finché è aperta.',
      ],
    },
  },
  {
    version: '1.0.474',
    date: '2026-09-08',
    notes: {
      en: [
        'On a Mac the player still opened the embed page in a browser: the WebView declines that load without reporting an error, so the previous fallback had nothing to react to. The player now watches for silence — if the bundled page has not spoken within six seconds, it loads the same page from the hub.',
      ],
      it: [
        'Su Mac il player apriva ancora la pagina dell’embed nel browser: la WebView rifiuta quel caricamento senza segnalare alcun errore, quindi il fallback precedente non aveva nulla a cui reagire. Ora il player sorveglia il silenzio — se la pagina inclusa non ha parlato entro sei secondi, carica la stessa pagina dall’hub.',
      ],
    },
  },
  {
    version: '1.0.473',
    date: '2026-09-08',
    notes: {
      en: [
        'A sample whose picture is gone now says so, instead of drawing an empty square. Most of the gallery is in that state today — the crops were lost before the panel existed — and the scores beside them are unaffected: they come from the stored vector, which is intact.',
      ],
      it: [
        'Un campione la cui immagine non c’è più ora lo dice, invece di disegnare un quadrato vuoto. Oggi gran parte della galleria è in quello stato — i ritagli erano già andati persi prima che il pannello esistesse — e i punteggi accanto non ne risentono: vengono dal vettore memorizzato, che è intatto.',
      ],
    },
  },
  {
    version: '1.0.472',
    date: '2026-09-08',
    notes: {
      en: [
        'Library → Review can re-analyse one person’s enrolled samples. Worst first, each with its crop and the reason — “looks like Dave (61%) more than like this person (12%)” — and a sample is flagged only when it could actually be auto-assigned to the other person. Remove is one tap, and nothing is removed for you.',
      ],
      it: [
        'Libreria → Revisione può rianalizzare i campioni di una persona. Peggiori in cima, ognuno col suo ritaglio e il motivo — “somiglia a Dave (61%) più che a questa persona (12%)” — e un campione è segnalato solo se potrebbe davvero essere auto-assegnato all’altra persona. Rimuovere è un tocco, e nessuno rimuove niente al posto tuo.',
      ],
    },
  },
  {
    version: '1.0.471',
    date: '2026-09-08',
    notes: {
      en: [
        'Opening the Cameras page now refreshes every camera’s thumbnail, two at a time, once — so the tiles below the fold are minutes old instead of hours. It stops when it has been round the list.',
        'What’s new is a panel now, not a one-line dialog: the build that just arrived is at the top, and every earlier update is listed under it by version and date, tap to open. Settings → Info opens the same panel.',
      ],
      it: [
        'Aprendo la pagina Telecamere ora si aggiorna la miniatura di ogni camera, due alla volta, una sola volta — così i riquadri sotto la piega sono vecchi di minuti e non di ore. Finito il giro, si ferma.',
        'Le novità sono un pannello, non più un avviso a una riga: in alto la build appena arrivata, sotto l’elenco di tutti gli aggiornamenti precedenti per versione e data, che si aprono al tocco. Impostazioni → Info apre lo stesso pannello.',
      ],
    },
  },
  {
    version: '1.0.470',
    date: '2026-09-08',
    notes: {
      en: [
        'The debug checkboxes changed with use: an edge crop that came back mirrored, and a box that does not match the path the track drew — which usually means two subjects ended up sharing one id. "Wrong class" and "audio-only" left; neither was what anyone was actually reporting.',
      ],
      it: [
        'Le caselle di debug sono cambiate con l’uso: un ritaglio sul bordo tornato specchiato, e un box che non coincide col percorso disegnato dalla traccia — che di solito significa due soggetti finiti sullo stesso id. Sono uscite "classe sbagliata" e "solo audio": non era quello che si segnalava davvero.',
      ],
    },
  },
  {
    version: '1.0.469',
    date: '2026-09-08',
    notes: {
      en: [
        'Marking an event for debug now offers the questions that keep coming back as checkboxes, so a mark carries a question without typing one. Ticking one writes its phrase into the note; the field below still takes anything the boxes cannot say.',
      ],
      it: [
        'Marcando un evento per il debug ora trovi come caselle le domande che ricorrono, così una marcatura porta con sé una domanda senza doverla scrivere. Spuntarne una scrive la sua frase nella nota; il campo sotto accetta ancora tutto ciò che le caselle non dicono.',
      ],
    },
  },
  {
    version: '1.0.468',
    date: '2026-09-08',
    notes: {
      en: [
        'The privacy-mask switch now says what is actually missing: no privacy zone is drawn on the camera. It used to give the same general "nothing is set up yet" sentence as every other control, which left no next step — and the next step is on the camera, not in this app.',
      ],
      it: [
        "L'interruttore della maschera privacy ora dice cosa manca davvero: sulla telecamera non è disegnata nessuna zona di privacy. Prima dava la stessa frase generica di ogni altro controllo, che non indicava alcun passo successivo — e il passo successivo è sulla telecamera, non in questa app.",
      ],
    },
  },
  {
    version: '1.0.467',
    date: '2026-09-08',
    notes: {
      en: [
        'Unticking every event kind used to leave invisible leftovers behind, so the list stayed empty and the counters disagreed with the boxes. The leftovers are cleared, and no ticks now means no constraint.',
        'Ticking only Faces or Plates therefore works on its own, across every kind, while narrowing them with a kind still works as before.',
        'A collapsed group now shows a partial mark when something inside it is ticked, so nothing can be on where you cannot see it.',
      ],
      it: [
        "Togliendo la spunta a tutti i tipi di evento restavano dietro dei residui invisibili, così la lista restava vuota e i contatori non coincidevano con le caselle. I residui vengono ripuliti, e nessuna spunta adesso vuol dire nessun vincolo.",
        "Spuntare solo Volti o Targhe funziona quindi da solo, su tutti i tipi, mentre restringerli a un tipo continua a funzionare come prima.",
        "Un gruppo chiuso mostra adesso un segno parziale quando qualcosa al suo interno è spuntato, così niente può essere attivo dove non lo vedi.",
      ],
    },
  },
  {
    version: '1.0.466',
    date: '2026-09-08',
    notes: {
      en: [
        'A filter that matched nothing on the first page used to stop the list from loading any further, so a narrow choice looked empty even when matches existed further back. The list now keeps reading until it finds them.',
        'Plates were the clearest case: they sat four pages deep and were never reached. Faces happened to match early, which is why the same defect looked intermittent.',
        'An empty list now says which kind of empty it is, and offers to load older events instead of ending the road.',
      ],
      it: [
        "Un filtro che non trovava nulla nella prima pagina impediva alla lista di caricare oltre, così una scelta stretta sembrava vuota anche quando i risultati c'erano più indietro. Adesso la lista continua a leggere finché li trova.",
        "Le targhe erano il caso più evidente: stavano quattro pagine più in là e non venivano mai raggiunte. I volti capitavano presto, ed è per questo che lo stesso difetto sembrava intermittente.",
        "Una lista vuota adesso dice di che vuoto si tratta, e propone di caricare gli eventi più vecchi invece di finire lì.",
      ],
    },
  },
  {
    version: '1.0.465',
    date: '2026-09-08',
    notes: {
      en: [
        'The event kinds you already had — Audio, Sensor, Control — now actually filter. Ticking one shows those events, unticking hides them; there is no second filter to find, because the tree you were already using is the one that works.',
        'Audio events start unticked, so the list opens on what you look at. A Default button puts the preset back without re-ticking everything by hand.',
        'The chip counts what you kept in the terms you picked it in, so a default that hides one thing reads as one thing hidden.',
      ],
      it: [
        "I tipi di evento che avevi già — Audio, Sensore, Controllo — adesso filtrano davvero. Spuntandone uno vedi quegli eventi, togliendo la spunta li nascondi, e non c'è un secondo filtro da cercare: quello che usavi è quello che funziona.",
        "Gli eventi audio partono senza spunta, così la lista si apre su quello che guardi. Un pulsante Predefinito rimette il preset senza dover rispuntare tutto a mano.",
        "Il contatore conta quello che hai tenuto nei termini in cui l'hai scelto, così un default che nasconde una cosa si legge come una cosa nascosta.",
      ],
    },
  },
  {
    version: '1.0.464',
    date: '2026-09-07',
    notes: {
      en: [
        'The events page can now filter by where an event came from, and audio-only events start hidden. The filter sits in More with the others, and the chip counts it, so a shorter list always says why it is shorter.',
        'Picking a class used to drag every sensor and audio event along with it, and picking a sensor selected nothing at all. Provenance is now its own axis, so both do what they say.',
        'The Recent strip on the Cameras screen has its own filter, in the same fan menu, showing detections by default and remembering what you choose.',
      ],
      it: [
        "La pagina eventi ora filtra anche per provenienza, e gli eventi di solo audio partono nascosti. Il filtro sta in Altro insieme agli altri e il contatore lo conta, così una lista più corta dice sempre perché lo è.",
        "Scegliere una classe si portava dietro ogni evento di sensore e di audio, e scegliere un sensore non selezionava nulla. La provenienza adesso è un asse suo, quindi entrambi fanno quello che dicono.",
        "La striscia Recenti nella schermata Camere ha un filtro suo, nello stesso menu a ventaglio, che di default mostra le rilevazioni e ricorda quello che scegli.",
      ],
    },
  },
  {
    version: '1.0.463',
    date: '2026-09-07',
    notes: {
      en: [
        'One record button, the same pair of buttons everywhere: press it, then Keep — with the duration on it — or Discard. On the live picture it records forward from now; on the recording it anchors a period you draw with the scrub, in either direction.',
        'Pressing it during playback no longer reports that the live view cannot be recorded, and the period you draw stops at the live edge instead of losing itself there.',
        'While you are drawing a period the timeline no longer buzzes at every step: the notch feedback belongs to looking for an event, not to choosing a moment.',
      ],
      it: [
        "Un solo pulsante di registrazione, e la stessa coppia di pulsanti ovunque: premi, poi Salva — con la durata sopra — oppure Scarta. Sull'immagine live registra da adesso in avanti; sul registrato fissa un periodo che disegni con lo scorrimento, in entrambe le direzioni.",
        "Premendolo durante la riproduzione non dice più che non può registrare la vista live, e il periodo che stai disegnando si ferma al bordo live invece di perdersi.",
        "Mentre disegni un periodo la timeline non vibra più a ogni passo: lo scatto delle tacche serve a cercare un evento, non a scegliere un momento.",
      ],
    },
  },
  {
    version: '1.0.462',
    date: '2026-09-07',
    notes: {
      en: [
        'Save a stretch of the recording from the timeline: press the record button during playback to anchor the period, scrub to the other end, then Save or Discard. The selected period is highlighted on the strip.',
        'While you are choosing, the recording does not play — you see the frame you scrubbed to. Nothing is created on the hub until you press Save, and a period that crosses a stretch with no recording says so before it is exported.',
      ],
      it: [
        "Salva un tratto di registrato dalla timeline: durante la riproduzione premi il pulsante di registrazione per fissare il periodo, scorri fino all'altro estremo, poi Salva o Scarta. Il periodo selezionato è evidenziato sulla striscia.",
        "Mentre scegli la registrazione non parte: vedi il fotogramma su cui ti sei fermato. Sull'hub non viene creato nulla finché non premi Salva, e un periodo che attraversa un tratto senza registrazione lo dice prima di esportare.",
      ],
    },
  },
  {
    version: '1.0.461',
    date: '2026-09-07',
    notes: {
      en: [
        'A host with nowhere to show a tile\'s linked-devices and view-options panels can now say so, and the embed stops drawing two buttons that would do nothing.',
      ],
      it: [
        "Un ospite che non ha dove mostrare i pannelli dispositivi collegati e opzioni di vista può dirlo, e l'embed smette di disegnare due pulsanti che non farebbero nulla.",
      ],
    },
  },
  {
    version: '1.0.460',
    date: '2026-09-06',
    notes: {
      en: [
        'Battery and signal icons are now buttons: tapping one opens the figures — charge, power source, sleeping, link type, signal and Wi-Fi network — on the stream and in the cameras list.',
        'What the camera does not report is said in words, never as a fabricated 0%.',
      ],
      it: [
        "Le icone di batteria e segnale sono diventate pulsanti: toccandone una si aprono i numeri — carica, alimentazione, sospensione, tipo di collegamento, segnale e rete Wi-Fi — sullo stream e nella lista camere.",
        "Ciò che la camera non riporta viene detto a parole, mai come uno 0% inventato.",
      ],
    },
  },
  {
    version: '1.0.459',
    date: '2026-09-06',
    notes: {
      en: ['Home Assistant cards: the embed no longer needs a viewing token in the page — Home Assistant carries it, and the events card URL stops carrying a credential.'],
      it: [
        "Card di Home Assistant: l'embed non ha più bisogno del token nella pagina, lo porta Home Assistant, e l'URL della card eventi smette di trasportare una credenziale.",
      ],
    },
  },
  {
    version: '1.0.458',
    date: '2026-09-06',
    notes: {
      en: ['Robot camera in landscape: with the timeline open the drive buttons move onto the visible picture and shrink to fit; the "…" is gone there, the timeline has its own.'],
      it: ['Camera del robot in landscape: con la timeline aperta i pulsanti di guida passano sul video visibile e si rimpiccioliscono; lì sparisce il "…", la timeline ha già il suo.'],
    },
  },
  {
    version: '1.0.457',
    date: '2026-09-06',
    notes: {
      en: ['A restart for an update waits for the snapshot downloads in flight — the crash right after an update on build 16.'],
      it: ['Il riavvio per un aggiornamento aspetta i download degli snapshot in corso: il crash subito dopo un aggiornamento sulla build 16.'],
    },
  },
  {
    version: '1.0.456',
    date: '2026-09-06',
    notes: {
      en: [
        'An OTA update asks before restarting the app.',
        'A newer TestFlight / store build is announced, with a button to open it.',
        "What's new: these notes, once per version and in Settings → Info.",
      ],
      it: [
        "Un aggiornamento OTA chiede conferma prima di riavviare l'app.",
        'Una build TestFlight / Store più recente viene segnalata, con il pulsante per aprirla.',
        'Novità: queste note, una volta per versione e in Impostazioni → Info.',
      ],
    },
  },
  {
    version: '1.0.455',
    date: '2026-09-06',
    notes: {
      en: [
        'Robot camera: a drive joystick in landscape, with Stop, light, Follow me and Return to dock.',
        'The controls button opens for robot cameras too.',
        'Battery and signal are glyphs in the toolbar; the day arrows fold on a narrow row.',
        'A sleeping camera shows the moon in its name chip.',
      ],
      it: [
        'Camera del robot: joystick di guida in landscape, con Stop, luce, Seguimi e Torna alla base.',
        'Il pulsante dei controlli si apre anche per le camere del robot.',
        'Batteria e segnale sono glifi nella toolbar; le frecce del giorno si ripiegano su riga stretta.',
        'Una camera dormiente mostra la luna nel chip del nome.',
      ],
    },
  },
]

export type WhatsNewLanguage = 'en' | 'it'

/**
 * The running version's notes, and everything that came before it.
 *
 * The whole list is kept — this file has never dropped an entry — and until now
 * only one of them was reachable: the launch dialog showed the current version
 * and Settings showed the same one again. An operator who skipped three updates
 * (or read the dialog while walking away from it) had no way back to what
 * changed. `past` is that way back.
 *
 * `latest` is null on a version with no entry — a dev client, or a build that
 * predates this file. That is not an error and it does not hide the history:
 * `past` still carries everything, so the screen has something true to show
 * rather than an empty panel.
 */
export function whatsNewHistory(version: string | null | undefined): WhatsNewHistory {
  const latest = whatsNewFor(version)
  return { latest, past: WHATS_NEW.filter((entry) => entry !== latest) }
}

export interface WhatsNewHistory {
  /** The entry for the version that is RUNNING — the one to highlight. */
  readonly latest: WhatsNewEntry | null
  /** Every other entry, newest first, exactly as the list is authored. */
  readonly past: readonly WhatsNewEntry[]
}

export function whatsNewFor(version: string | null | undefined): WhatsNewEntry | null {
  if (!version) return null
  return WHATS_NEW.find((e) => e.version === version) ?? null
}

/** The notes in the operator's language, English when a language has none. */
export function whatsNewLines(entry: WhatsNewEntry, language: string): readonly string[] {
  const lang: WhatsNewLanguage = language.toLowerCase().startsWith('it') ? 'it' : 'en'
  const lines = entry.notes[lang]
  return lines.length > 0 ? lines : entry.notes.en
}

/** `major.minor.patch` → numbers, or null for anything else (a dev tag). */
function parseVersion(version: string): readonly [number, number, number] | null {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version)
  if (m === null) return null
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

/** Semver order of two parsed versions: negative when `a` is older. */
function compareVersions(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

/**
 * Every entry the operator has not read: newer than the last version they
 * saw, up to and including the one now running, newest first.
 *
 * Semver order, never string order (`0.1.10` is newer than `0.1.9`). Nothing
 * seen yet (or a stored value that is not a version) means only the running
 * version's own entry, as before. A last-seen version that has no entry is
 * fine — the range is by version number, not by list position. Running the
 * same version, or an older one (a downgrade), shows nothing.
 */
export function whatsNewSince(
  lastSeenVersion: string | null,
  current: string | null | undefined,
): readonly WhatsNewEntry[] {
  if (!current) return []
  const now = parseVersion(current)
  if (now === null) return []
  const seen = lastSeenVersion === null ? null : parseVersion(lastSeenVersion)
  if (seen === null) {
    const own = whatsNewFor(current)
    return own === null ? [] : [own]
  }
  return WHATS_NEW.filter((entry) => {
    const v = parseVersion(entry.version)
    return v !== null && compareVersions(v, seen) > 0 && compareVersions(v, now) <= 0
  })
    .slice()
    .sort((a, b) => {
      const va = parseVersion(a.version)
      const vb = parseVersion(b.version)
      return va === null || vb === null ? 0 : compareVersions(vb, va)
    })
}

/**
 * Show the notes at launch when the operator missed at least one entry:
 * the running version's own, or any version skipped on the way to it. A
 * version with no entry and nothing missed announces nothing.
 */
export function shouldShowWhatsNew(lastSeenVersion: string | null, current: string | null | undefined): boolean {
  if (!current) return false
  if (lastSeenVersion === current) return false
  return whatsNewSince(lastSeenVersion, current).length > 0
}
