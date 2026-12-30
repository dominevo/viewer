require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name           = 'dominevo-push-kit'
  s.version        = package['version']
  s.summary        = 'Shared state between the app and its notification extensions'
  s.description    = 'Writes the device registration (private key, endpoint, token) into the shared keychain group the notification service extension reads.'
  s.license        = package['license'] || 'MIT'
  s.authors        = package['author'] || 'Dominevo'
  s.homepage       = package['homepage'] || 'https://github.com/dominevo/dominevo'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.4'
  s.source         = { :git => 'https://github.com/example/dominevo-push-kit.git', :tag => "#{s.version}" }
  s.static_framework = true
  # The pure core is compiled into the app AND into each extension target.
  s.source_files   = 'ios/Core/*.swift', 'ios/Walkie/*.swift', 'ios/Module/*.swift'
  s.requires_arc   = true
  # The doorbell ring (planning#972): the call-push registry and the system call provider.
  s.frameworks     = 'PushKit', 'CallKit', 'WatchConnectivity', 'UserNotifications', 'WidgetKit'
  # Live progress (planning#1596): newer than the lowest iOS the app runs on.
  s.weak_frameworks = 'ActivityKit'

  s.dependency "ExpoModulesCore"
  s.dependency "ExpoNotifications"
  # The sound of an answered doorbell call: the app target's only, no extension compiles it.
  s.dependency "dominevo-live-call"
end
