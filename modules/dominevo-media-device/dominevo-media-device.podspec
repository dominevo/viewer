require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name           = 'dominevo-media-device'
  s.version        = package['version']
  s.summary        = 'The screen brightness and the appearance of audio outputs, for a media player'
  s.description    = 'Screen brightness of the player and an event when headphones or a speaker appear or go away. Never touches the audio session.'
  s.license        = package['license'] || 'MIT'
  s.authors        = package['author'] || 'Dominevo'
  s.homepage       = package['homepage'] || 'https://github.com/dominevo/dominevo'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { :git => 'https://github.com/example/dominevo-media-device.git', :tag => "#{s.version}" }
  s.static_framework = true
  s.source_files   = 'ios/Core/*.swift', 'ios/Module/*.swift'
  s.frameworks     = 'AVFoundation', 'UIKit'
  s.requires_arc   = true

  s.dependency "ExpoModulesCore"
end
