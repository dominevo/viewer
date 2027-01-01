require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name           = 'dominevo-live-picture'
  # No module name of its own: the list of Expo modules the app generates imports a pod under its name.
  s.version        = package['version']
  s.summary        = 'The native live picture of a camera over the hub live protocol'
  s.description    = 'Rules, display layer, sound on one timeline, picture in picture and the Expo view of a native live picture.'
  s.license        = package['license']
  s.authors        = 'Dominevo'
  s.homepage       = 'https://github.com/dominevo/dominevo'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { :git => 'https://github.com/example/dominevo-live-picture.git', :tag => "#{s.version}" }
  s.static_framework = true
  # Without ios/Trial (the trial app and its generated camera) and ios/Tests.
  s.source_files   = 'ios/{Core,Render,Pip,Module}/*.swift'
  s.frameworks     = 'AVFoundation', 'AVKit', 'CoreMedia', 'VideoToolbox'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }

  s.dependency 'ExpoModulesCore'
  # The protocol, the carriers and the check of the hub's certificate: one copy, the call's.
  s.dependency 'dominevo-live-call'
end
