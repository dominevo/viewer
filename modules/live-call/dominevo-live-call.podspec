require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name           = 'dominevo-live-call'
  s.module_name    = 'DominevoLiveCall'
  s.version        = package['version']
  s.summary        = 'The native sound of an answered doorbell call over the hub live protocol'
  s.description    = 'Rules, carriers, audio and the one owner of an answered doorbell call. The push-kit drives it from CallKit.'
  s.license        = package['license']
  s.authors        = 'Dominevo'
  s.homepage       = 'https://github.com/dominevo/dominevo'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { :git => 'https://github.com/example/dominevo-live-call.git', :tag => "#{s.version}" }
  s.static_framework = true
  # Without ios/Trial (the trial apps) and ios/Tests.
  s.source_files   = 'ios/{Core,Carriers,Call,Audio,WebRTC}/*.swift'
  s.frameworks     = 'AVFoundation', 'Security'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }

  # The data channel to a hub at an http address: the library react-native-webrtc brings.
  s.dependency 'JitsiWebRTC', '~> 124.0.0'
end
