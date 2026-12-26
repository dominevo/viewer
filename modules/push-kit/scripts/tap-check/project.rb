# Debug only. Generates the Xcode project of the tap check: a host app, the REAL content extension (the folders the config plugin
# compiles, its storyboard and its Info.plist) with `Probe.m` added, and the UI tests.
require 'xcodeproj'
require 'json'
kit, out = File.expand_path(ARGV[0]), File.expand_path(ARGV[1])
check = __dir__
team = 'TAPCHECK00'
options = { appGroup: 'group.app.tapcheck.host', keychainGroup: 'app.tapcheck.shared', servicePrefix: 'tapcheck', databasePath: 'db/x.db',
            darwinNotificationName: 'tapcheck.n', categoryId: 'tapcheck', mediaCategoryId: 'tapcheck-media', teamId: team }
keys = options.to_h { |name, value| ["PushKit#{name[0].upcase}#{name[1..]}", value] }
base = { 'CFBundleExecutable' => '$(EXECUTABLE_NAME)', 'CFBundleIdentifier' => '$(PRODUCT_BUNDLE_IDENTIFIER)', 'CFBundleName' => '$(PRODUCT_NAME)',
         'CFBundlePackageType' => '$(PRODUCT_BUNDLE_PACKAGE_TYPE)', 'CFBundleShortVersionString' => '1.0', 'CFBundleVersion' => '1',
         'CFBundleInfoDictionaryVersion' => '6.0', 'NSAppTransportSecurity' => { 'NSAllowsLocalNetworking' => true } }.merge(keys)
extension = { 'NSExtension' => { 'NSExtensionPointIdentifier' => 'com.apple.usernotifications.content-extension', 'NSExtensionMainStoryboard' => 'MainInterface',
  'NSExtensionAttributes' => { 'UNNotificationExtensionCategory' => %w[tapcheck tapcheck-media], 'UNNotificationExtensionDefaultContentHidden' => true,
    'UNNotificationExtensionUserInteractionEnabled' => true, 'UNNotificationExtensionInitialContentSizeRatio' => 0.2, 'UNNotificationExtensionOverridesDefaultTitle' => false } } }
Xcodeproj::Plist.write_to_path(base.merge('UILaunchScreen' => {}), "#{out}/App.plist")
Xcodeproj::Plist.write_to_path(base.merge(extension).merge('CFBundleDisplayName' => 'Tap check'), "#{out}/Extension.plist")
Xcodeproj::Plist.write_to_path({ 'com.apple.security.application-groups' => [options[:appGroup]], 'keychain-access-groups' => ["#{team}.#{options[:keychainGroup]}"] }, "#{out}/Entitlements.plist")
storyboard = File.read("#{kit}/plugin/options.js")[/return `(<\?xml.*?<\/document>\n)`/m, 1]
File.write("#{out}/MainInterface.storyboard", storyboard.gsub('${module}', 'PushKitNotificationContent'))

project = Xcodeproj::Project.new("#{out}/TapCheck.xcodeproj")
app = project.new_target(:application, 'Host', :ios, '16.0')
content = project.new_target(:app_extension, 'PushKitNotificationContent', :ios, '16.0')
tests = project.new_target(:ui_test_bundle, 'TapCheck', :ios, '16.0')
add = ->(target, files) { files.each { |file| target.source_build_phase.add_file_reference(project.main_group.new_file(file)) } }
core = Dir["#{kit}/ios/Core/**/*.swift"]
add.(app, core + ["#{check}/App.swift"])
add.(content, core + Dir["#{kit}/ios/{WidgetViews,ContentExtension}/**/*.swift"] + ["#{check}/Probe.m"])
add.(tests, ["#{check}/TapCheck.swift"])
content.resources_build_phase.add_file_reference(project.main_group.new_file("#{out}/MainInterface.storyboard"))
content.add_system_framework(%w[UserNotificationsUI UserNotifications])
common = { 'SWIFT_VERSION' => '5.0', 'CODE_SIGN_IDENTITY' => '-', 'CODE_SIGN_STYLE' => 'Manual', 'TARGETED_DEVICE_FAMILY' => '1', 'GENERATE_INFOPLIST_FILE' => 'NO',
           'SWIFT_ACTIVE_COMPILATION_CONDITIONS' => 'DEBUG', 'ENABLE_DEBUG_DYLIB' => 'NO', 'ONLY_ACTIVE_ARCH' => 'YES', 'CLANG_ENABLE_MODULES' => 'YES' }
{ app => { 'PRODUCT_BUNDLE_IDENTIFIER' => 'app.tapcheck.host', 'INFOPLIST_FILE' => "#{out}/App.plist", 'CODE_SIGN_ENTITLEMENTS' => "#{out}/Entitlements.plist" },
  content => { 'PRODUCT_BUNDLE_IDENTIFIER' => 'app.tapcheck.host.content', 'INFOPLIST_FILE' => "#{out}/Extension.plist", 'CODE_SIGN_ENTITLEMENTS' => "#{out}/Entitlements.plist" },
  tests => { 'PRODUCT_BUNDLE_IDENTIFIER' => 'app.tapcheck.tests', 'GENERATE_INFOPLIST_FILE' => 'YES', 'TEST_TARGET_NAME' => 'Host' }
}.each { |target, settings| target.build_configurations.each { |c| c.build_settings.merge!(common, settings) } }
app.add_dependency(content)
tests.add_dependency(app)
embed = app.new_copy_files_build_phase('Embed')
embed.symbol_dst_subfolder_spec = :plug_ins
embed.add_file_reference(content.product_reference)
scheme = Xcodeproj::XCScheme.new
scheme.add_build_target(app)
scheme.add_test_target(tests)
project.save
scheme.save_as(project.path, 'TapCheck', true)
