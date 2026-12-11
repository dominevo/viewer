require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name           = 'dominevo-significant-location'
  s.version        = package['version']
  s.summary        = 'iOS significant-location-change delivery that survives a background relaunch'
  s.description    = 'Runs CLLocationManager significant-change monitoring (about 500 m, cell-tower based, no GPS) and keeps each fix until the app can read it.'
  s.license        = package['license'] || 'MIT'
  s.authors        = package['author'] || 'Dominevo'
  s.homepage       = package['homepage'] || 'https://github.com/dominevo/dominevo'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.4'
  s.source         = { :git => 'https://github.com/example/dominevo-significant-location.git', :tag => "#{s.version}" }
  s.static_framework = true
  s.source_files   = 'ios/Core/*.swift', 'ios/Module/*.swift'
  s.requires_arc   = true

  s.dependency "ExpoModulesCore"
end
