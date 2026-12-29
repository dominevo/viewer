"use strict";

// What the iPhone says when it asks for a permission, in the app's languages (planning#1317). English is the base:
// app.config.ts writes it into Info.plist, and Expo writes one `<language>.lproj/InfoPlist.strings` per language here.
// A key missing in one language, or a plugin adding a text of its own, fails app-config-permission-texts.spec.ts.
// The calendar text is the push kit's (`native.calendar.accessUsage` in locales/), so it is read, not repeated.
const calendarText = (language) => require(`./locales/${language}.json`).native.calendar.accessUsage;

// iOS 10 and older read the first key, later versions the second: one text for both.
const locationAlways = (text) => ({
  NSLocationAlwaysUsageDescription: text,
  NSLocationAlwaysAndWhenInUseUsageDescription: text,
});

const calendars = (language) => ({
  NSCalendarsUsageDescription: calendarText(language),
  NSCalendarsFullAccessUsageDescription: calendarText(language),
});

exports.PERMISSION_TEXTS = {
  en: {
    // Every use of the microphone: two-way talk to cameras (WebView getUserMedia, the walkie) and the speaking
    // exercises of apps.
    NSMicrophoneUsageDescription:
      "Dominevo uses the microphone for two-way talk to your cameras and for the speaking exercises in apps.",
    NSCameraUsageDescription:
      "Dominevo uses the camera to scan the QR code that links this device to your hub and to take the photos you add in apps.",
    NSSpeechRecognitionUsageDescription:
      "Dominevo uses speech recognition to understand what you say in the speaking exercises in apps.",
    NSPhotoLibraryUsageDescription:
      "Dominevo uses your photo library only for the photos and videos you choose yourself.",
    NSPhotoLibraryAddUsageDescription: "Dominevo saves a picture or a clip to your photos when you ask for it.",
    NSLocalNetworkUsageDescription:
      "Dominevo uses the local network to find your hub and reach it on Wi-Fi without going through the internet.",
    ...locationAlways(
      "Dominevo sends this phone's location to your own hub, even when the app is closed and while you move, so your places and automations know when you arrive or leave. It goes only to your hub.",
    ),
    NSLocationWhenInUseUsageDescription:
      "Dominevo sends this phone's location to your own hub while the app is open. It goes only to your hub.",
    NSMotionUsageDescription:
      "Dominevo can send your step count to your own hub if you turn it on. It goes only to your hub.",
    // No screen asks for Face ID: the secure store references its API, so the key must exist.
    NSFaceIDUsageDescription: "Dominevo can use Face ID to protect the sign-in saved on this phone.",
    ...calendars("en"),
  },
  it: {
    NSMicrophoneUsageDescription:
      "Dominevo usa il microfono per parlare attraverso le telecamere e per gli esercizi di pronuncia nelle app.",
    NSCameraUsageDescription:
      "Dominevo usa la fotocamera per leggere il codice QR che collega questo dispositivo al tuo hub e per scattare le foto che aggiungi nelle app.",
    NSSpeechRecognitionUsageDescription:
      "Dominevo usa il riconoscimento vocale per capire quello che dici negli esercizi di pronuncia nelle app.",
    NSPhotoLibraryUsageDescription: "Dominevo usa la tua libreria foto solo per le foto e i video che scegli tu.",
    NSPhotoLibraryAddUsageDescription: "Dominevo salva un'immagine o una clip nelle tue foto quando lo chiedi.",
    NSLocalNetworkUsageDescription:
      "Dominevo usa la rete locale per trovare il tuo hub e raggiungerlo in Wi-Fi senza passare da internet.",
    ...locationAlways(
      "Dominevo invia la posizione di questo telefono al tuo hub, anche con l'app chiusa e mentre ti muovi, così i luoghi e le automazioni sanno quando arrivi e quando parti. Va solo al tuo hub.",
    ),
    NSLocationWhenInUseUsageDescription:
      "Dominevo invia la posizione di questo telefono al tuo hub mentre l'app è aperta. Va solo al tuo hub.",
    NSMotionUsageDescription:
      "Dominevo può inviare il numero dei tuoi passi al tuo hub, se lo attivi. Va solo al tuo hub.",
    NSFaceIDUsageDescription: "Dominevo può usare Face ID per proteggere l'accesso salvato su questo telefono.",
    ...calendars("it"),
  },
};
