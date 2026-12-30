package expo.modules.dominevolivecall

/** The decisions the Android classes of the ring only carry out. */
internal fun checkRingRules() {
  checkMemory()
  checkRingScreen()
  checkService()
}

private fun checkMemory() {
  test("an ended ring is remembered to its expiry, a minute without one, and only so many") {
    var now = 0L
    val ended = EndedRings { now }
    ended.end("a", 5000)
    ended.end("b")
    expect("both", listOf(true, true), listOf(ended.isEnded("a"), ended.isEnded("b")))
    now = 5000
    expect("a expired", listOf(false, true), listOf(ended.isEnded("a"), ended.isEnded("b")))
    now = EndedRings.UNKNOWN_EXPIRY_MS
    expect("b expired", false, ended.isEnded("b"))
    for (index in 0..EndedRings.MAX) ended.end("r$index", now + 1000)
    expect("the oldest is let go", listOf(false, true), listOf(ended.isEnded("r0"), ended.isEnded("r${EndedRings.MAX}")))
  }
}

private class Screen(val ended: EndedRings) {
  var closed = 0
  val screen = RingScreen(ended) { closed += 1 }
}

private fun checkRingScreen() {
  test("the ring screen closes when the call it shows ends") {
    val on = Screen(EndedRings { 0 })
    expect("shown", RingStep.SHOW, on.screen.take("a", isAnswer = false))
    expect("answered from the notification", RingStep.ANSWER, on.screen.take("a", isAnswer = true))
    on.ended.end("a")
    expect("closed", 1, on.closed)
  }

  test("a second ring replaces what is shown") {
    val on = Screen(EndedRings { 0 })
    on.screen.take("a", isAnswer = false)
    expect("shown", RingStep.SHOW, on.screen.take("b", isAnswer = false))
    on.ended.end("a")
    expect("the replaced one closes nothing", 0, on.closed)
    on.ended.end("b")
    expect("closed", 1, on.closed)
  }

  test("an ended call is neither shown nor answered") {
    val ended = EndedRings { 0 }
    ended.end("a")
    for (isAnswer in listOf(true, false)) {
      val alone = Screen(ended)
      expect("alone $isAnswer", RingStep.IGNORE, alone.screen.take("a", isAnswer))
      expect("alone closed $isAnswer", 1, alone.closed)
    }
    val on = Screen(ended)
    on.screen.take("b", isAnswer = false)
    expect("beside another", RingStep.IGNORE, on.screen.take("a", isAnswer = true))
    expect("the other stays", 0, on.closed)
  }

  test("a screen that is gone is told nothing") {
    val on = Screen(EndedRings { 0 })
    on.screen.take("a", isAnswer = false)
    on.screen.gone()
    on.ended.end("a")
    expect("not closed", 0, on.closed)
  }
}

private fun checkService() {
  test("a service still starting is not stopped, and says what it became once") {
    val start = ForegroundStart()
    val said = mutableListOf<ForegroundGrant>()
    var stops = 0
    start.said(ForegroundGrant.FULL)
    start.begin(said::add)
    start.unlessStarting { stops += 1 }
    expect("kept", 0, stops)
    start.said(ForegroundGrant.LISTEN_ONLY)
    start.said(ForegroundGrant.FULL)
    expect("once", listOf(ForegroundGrant.LISTEN_ONLY), said.toList())
    start.unlessStarting { stops += 1 }
    expect("stopped", 1, stops)
  }

  test("only a service this side did not stop is gone under its calls") {
    val generation = ServiceGeneration()
    val first = generation.start()
    expect("gone by itself", true, generation.isGone(first))
    generation.stop()
    expect("stopped by us", false, generation.isGone(first))
    expect("the next one", true, generation.isGone(generation.start()))
  }

  test("the service's types by Android version and microphone") {
    fun types(sdk: Int, withMicrophone: Boolean) = serviceTypes(sdk, withMicrophone, phoneCall = 4, microphone = 128)
    expect("9", 0, types(28, true))
    expect("10", 4, types(29, true))
    expect("11", 132, types(30, true))
    expect("11 without", 4, types(30, false))
  }

  test("a call answered in the system's own screen is not answered again") {
    val answer = SystemAnswer()
    var asked = 0
    val said = mutableListOf<Boolean>()
    answer.answer(said::add) { done ->
      asked += 1
      done(false)
    }
    answer.isBySystem = true
    answer.answer(said::add) { asked += 1 }
    expect("asked once", 1, asked)
    expect("said", listOf(false, true), said.toList())
  }

  test("a cancelled unlock forgets the answer only when the sound is not native") {
    expect("native stays", false, forgetsAnswerOnCancelledUnlock(isNative = true))
    expect("JavaScript's is given up", true, forgetsAnswerOnCancelledUnlock(isNative = false))
  }
}
