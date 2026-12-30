package expo.modules.dominevolivecall

/** The Kotlin twins of `ios/Tests/LiveCallPrivacyTests.swift`, under the same names. */
private val secret = MuLaw.encode(9000)
private val spoken = MuLaw.encode(1000)

internal fun checkLiveCallPrivacy() {
  checkWhatWasSpokenMuted()
  checkTheWishToTalk()
  checkRebuildsAndTheRest()
}

private fun checkWhatWasSpokenMuted() {
  test("words spoken while muted are not sent after the unmute") {
    val phone = Phone.live()
    phone.talk()
    phone.clock.advance(500)
    // Half a frame is left waiting in the framer.
    phone.hear(20, 0)
    phone.call.setMuted(true)
    phone.clock.advance(200)
    phone.call.setMuted(false)
    phone.clock.advance(50)
    // 50 ms spoken while muted and 50 ms after the unmute, in one piece.
    val piece = ShortArray(800) { if (it < 400) 9000 else 1000 }
    phone.audio.events?.invoke(CallAudioEvent.Microphone(piece, 100))
    phone.clock.advance(100)
    phone.hear(100, 0, 1000)
    val sent = phone.voices.flatMap { it.toList() }
    expect("nothing of the muted", false, secret in sent)
    expect("the rest", true, spoken in sent)
  }

  test("nothing spoken before the first unmute is sent") {
    val phone = Phone.live()
    phone.clock.advance(500)
    phone.talk()
    phone.hear(100, 40)
    expect("nothing", 0, phone.voices.size)
    phone.clock.advance(200)
    phone.hear(40, 0)
    expect("then", secret, phone.voices.last().first())
  }

  test("nothing spoken before the unmute after a reconnection is sent") {
    val phone = Phone.live()
    phone.talk()
    phone.carrier.drop()
    phone.clock.advance(1000)
    phone.greet()
    phone.hubOpens()
    phone.config()
    phone.sound(4)
    phone.talk()
    phone.hear(100, 40)
    expect("nothing", 0, phone.voices.size)
  }

  test("after the mute only silence goes, also from a piece that began before") {
    val phone = Phone.live()
    phone.talk()
    phone.clock.advance(500)
    phone.call.setMuted(true)
    phone.clock.advance(50)
    phone.hear(100, 0)
    expect("something", true, phone.voices.isNotEmpty())
    expect("silence", true, phone.voices.all { frame -> frame.all { it == MuLaw.SILENCE } })
  }

  test("a frame is as old as its capture and not as its arrival") {
    val phone = Phone.live()
    phone.talk()
    phone.clock.advance(1000)
    // Later than the hub plays anything.
    phone.hear(40, 400)
    expect("nothing", 0, phone.voices.size)
  }
}

private fun checkTheWishToTalk() {
  test("an unmute while a rebuild is pending is applied after it") {
    val phone = Phone.live()
    phone.audio.events?.invoke(CallAudioEvent.Changed)
    // The engine is stopped: nothing can be opened on it.
    phone.audio.microphone = MicrophoneStart.FAILED
    phone.call.setMuted(false)
    expect("kept", false, phone.call.status.isMuted)
    phone.audio.microphone = MicrophoneStart.OPEN
    phone.clock.advance(300)
    expect("tap", true, phone.audio.hasTap)
    expect("unmuted", false, phone.call.status.isMuted)
    expect("asked", true, "ask talk" in phone.log)
  }

  test("an unmute while the link is lost is answered with a status") {
    val phone = Phone.live()
    phone.carrier.drop()
    val before = phone.statuses.size
    phone.call.setMuted(false)
    expect("one more", before + 1, phone.statuses.size)
    expect("muted", true, phone.statuses.last().isMuted)
    expect("reconnecting", LiveCallState.Reconnecting, phone.statuses.last().state)
  }

  test("every microphone that does not open is answered with a status") {
    for (result in listOf(MicrophoneStart.FAILED, MicrophoneStart.DENIED)) {
      val phone = Phone.live()
      phone.audio.microphone = result
      repeat(2) {
        val before = phone.statuses.size
        phone.call.setMuted(false)
        expect("$result", true, phone.statuses.size > before)
        expect("$result", true, phone.statuses.last().isMuted)
      }
    }
  }

  test("an unmute without the right is answered with a status") {
    val phone = Phone()
    phone.ring()
    phone.call.answer()
    phone.call.systemActivated()
    phone.hubOpens(canTalk = false)
    val before = phone.statuses.size
    phone.call.setMuted(false)
    expect("one more", before + 1, phone.statuses.size)
    expect("muted", true, phone.statuses.last().isMuted)
  }

  test("a microphone that does not open again mutes the line too") {
    val phone = Phone()
    phone.ring()
    phone.call.answer()
    phone.call.systemActivated()
    // Before the hub opened the stream: the line waits to ask for the talk.
    phone.call.setMuted(false)
    phone.audio.events?.invoke(CallAudioEvent.Changed)
    phone.audio.microphone = MicrophoneStart.FAILED
    phone.clock.advance(300)
    expect("muted", true, phone.call.status.isMuted)
    phone.hubOpens()
    expect("no talk", false, "ask talk" in phone.log)
  }

  test("a change said by the open itself keeps the wish and is bounded") {
    for (isHealed in listOf(true, false)) {
      val phone = Phone.live()
      phone.carrier.pongs = true
      phone.audio.microphone = MicrophoneStart.FAILED
      phone.audio.beforeOpened = { phone.audio.events?.invoke(CallAudioEvent.Changed) }
      phone.call.setMuted(false)
      expect("kept", false, phone.call.status.isMuted)
      if (isHealed) {
        phone.audio.beforeOpened = null
        phone.audio.microphone = MicrophoneStart.OPEN
      }
      phone.sound(4)
      phone.clock.advance(10_000)
      expect("muted $isHealed", !isHealed, phone.call.status.isMuted)
      expect("tap $isHealed", isHealed, phone.audio.hasTap)
      expect("live", LiveCallState.Live, phone.state)
      expect("bounded", true, phone.audio.starts < 15)
    }
  }
}

private fun checkRebuildsAndTheRest() {
  test("a rebuild that fails is tried again") {
    val phone = Phone.live()
    phone.audio.events?.invoke(CallAudioEvent.Changed)
    phone.audio.isStartable = false
    phone.clock.advance(1800)
    expect("live", LiveCallState.Live, phone.state)
    phone.audio.isStartable = true
    phone.clock.advance(300)
    expect("started", 2, phone.audio.starts)
    val played = phone.audio.played.size
    phone.sound(4)
    expect("heard", true, phone.audio.played.size > played)
  }

  test("a rebuild that keeps failing ends the call after three seconds") {
    val phone = Phone.live()
    phone.carrier.pongs = true
    phone.audio.events?.invoke(CallAudioEvent.Changed)
    phone.audio.isStartable = false
    phone.clock.advance(3299)
    expect("live", LiveCallState.Live, phone.state)
    phone.clock.advance(1)
    expect("over", LiveCallState.Ended(LiveCallEnd.AudioUnavailable), phone.state)
    expect("attempts", 12, phone.audio.attempts)
  }

  test("an end or a deactivation stops the retries") {
    for (isEnd in listOf(true, false)) {
      val phone = Phone.live()
      phone.carrier.pongs = true
      phone.audio.events?.invoke(CallAudioEvent.Changed)
      phone.audio.isStartable = false
      phone.clock.advance(700)
      val attempts = phone.audio.attempts
      expect("tried", true, attempts > 2)
      if (isEnd) phone.call.end(LiveCallEnd.HungUp) else phone.call.systemDeactivated()
      phone.clock.advance(10_000)
      expect("$isEnd", attempts, phone.audio.attempts)
    }
  }

  test("frames the audio does not take do not end the call") {
    val phone = Phone()
    phone.audio.isPlayable = false
    phone.answerAndHear()
    expect("live", LiveCallState.Live, phone.state)
    phone.clock.advance(3000)
    expect("live", LiveCallState.Live, phone.state)
  }

  test("a deactivation without an activation ends the call after a minute") {
    val phone = Phone.live()
    phone.carrier.pongs = true
    phone.call.systemDeactivated()
    phone.clock.advance(30_000)
    phone.call.systemDeactivated()
    phone.clock.advance(29_999)
    expect("live", LiveCallState.Live, phone.state)
    phone.clock.advance(1)
    expect("over", LiveCallState.Ended(LiveCallEnd.Interrupted), phone.state)
  }

  test("an activation in time keeps the call") {
    val phone = Phone.live()
    phone.carrier.pongs = true
    phone.call.systemDeactivated()
    phone.clock.advance(59_000)
    phone.call.systemActivated()
    phone.clock.advance(10_000)
    expect("live", LiveCallState.Live, phone.state)
  }

  test("what the old carrier says after a redial is ignored") {
    val phone = Phone.live()
    val old = phone.carrier
    old.drop()
    phone.clock.advance(1000)
    phone.greet()
    phone.hubOpens()
    phone.config()
    phone.sound(4)
    old.says("""{"t":"bye","reason":"access-changed"}""")
    old.emit(CarrierEvent.Ended(CarrierEnd.Failed))
    phone.clock.settle()
    expect("live", LiveCallState.Live, phone.state)
    expect("two", 2, phone.hub.dials)
  }
}
