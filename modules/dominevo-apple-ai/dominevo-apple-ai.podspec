require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name           = 'dominevo-apple-ai'
  s.version        = package['version']
  s.summary        = 'The system language model and the system translation engine of this phone'
  s.description    = 'Runs text through the on-device system model (FoundationModels) and the on-device translation engine (Translation). Nothing is downloaded or bundled, no text leaves the phone, and no failure carries text.'
  s.license        = package['license'] || 'MIT'
  s.authors        = package['author'] || 'Dominevo'
  s.homepage       = package['homepage'] || 'https://github.com/dominevo/dominevo'
  # The app's own deployment target. Both frameworks are newer than it: every use sits behind an availability
  # check, and they are weak-linked so a phone without them still launches.
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.4'
  s.source         = { :git => 'https://github.com/example/dominevo-apple-ai.git', :tag => "#{s.version}" }
  s.static_framework = true
  s.source_files   = 'ios/Core/*.swift', 'ios/System/*.swift', 'ios/Module/*.swift'
  s.weak_frameworks = 'FoundationModels', 'Translation'
  s.requires_arc   = true

  s.dependency "ExpoModulesCore"
end
