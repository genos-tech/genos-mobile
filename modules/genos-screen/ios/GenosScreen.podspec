Pod::Spec.new do |s|
  s.name           = 'GenosScreen'
  s.version        = '1.0.0'
  s.summary        = 'Shows the phone\'s screen in a call'
  s.description    = 'Opens the system\'s own window for it, and hears from the extension that sends the screen'
  s.license        = 'UNLICENSED'
  s.author         = 'Genos'
  s.homepage       = 'https://genosai.dev'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/genos-tech/genos-mobile.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
