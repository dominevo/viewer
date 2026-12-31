package expo.modules.dominevopushkit.callpush

/** Why something about call pushes did not happen, or `OK`. The words are the ones JavaScript reads. */
enum class CallPushReason(val word: String) {
  OK("ok"),
  NOT_SUPPORTED("not-supported"),
  NOT_CONFIGURED("not-configured"),
  UNREACHABLE("unreachable"),
  REFUSED("refused"),
  NO_SECURE_HARDWARE("no-secure-hardware"),
  NO_GOOGLE_SERVICES("no-google-services"),
}
