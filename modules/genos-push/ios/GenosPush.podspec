Pod::Spec.new do |s|
  s.name           = 'GenosPush'
  s.version        = '1.0.0'
  s.summary        = 'The key that opens a notification on this phone'
  s.description    = 'Makes and removes the key the server seals notification text with, and sends an answer'
  s.license        = 'UNLICENSED'
  s.author         = 'Genos'
  s.homepage       = 'https://genosai.dev'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/genos-tech/genos-mobile.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  # For an answer typed in a notification: this library is the one iOS tells.
  s.dependency 'ExpoNotifications'

  s.source_files = '*.swift'
  # The mark on the call screen of iOS (`RingHost.swift`).
  s.resources = '*.png'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
