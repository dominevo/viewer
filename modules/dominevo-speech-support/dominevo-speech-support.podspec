require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name           = 'dominevo-speech-support'
  s.version        = package['version']
  s.summary        = 'Which speech languages this phone can do on its own'
  s.description    = 'Read-only probes: on-device recognition support for a language (iOS) and text-to-speech language status (Android). Never asks for a permission and never touches the audio session.'
  s.license        = package['license'] || 'MIT'
  s.authors        = package['author'] || 'Dominevo'
  s.homepage       = package['homepage'] || 'https://github.com/dominevo/dominevo'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.4'
  s.source         = { :git => 'https://github.com/example/dominevo-speech-support.git', :tag => "#{s.version}" }
  s.static_framework = true
  s.source_files   = 'ios/Core/*.swift', 'ios/Module/*.swift'
  s.requires_arc   = true

  s.dependency "ExpoModulesCore"
end
