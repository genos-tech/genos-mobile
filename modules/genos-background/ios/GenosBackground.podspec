Pod::Spec.new do |s|
  s.name           = 'GenosBackground'
  s.version        = '1.0.0'
  s.summary        = 'Blurs or replaces what is behind a person in a call'
  s.description    = 'Finds the person in each picture of the camera, on the phone, before it is sent'
  s.license        = 'UNLICENSED'
  s.author         = 'Genos'
  s.homepage       = 'https://genosai.dev'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/genos-tech/genos-mobile.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  # Its camera hands every picture to a processor of ours (`BackgroundProcessor.swift`).
  s.dependency 'livekit-react-native-webrtc'
  # Imported by name in the Swift; its version is the one the library above asks for.
  s.dependency 'LiveKitWebRTC'

  s.source_files = '*.swift'
  # The web app's own drawings (`genos-frontend/src/features/huddle/backgrounds`), as PNG.
  s.resources = 'genos-background-*.png'
  s.frameworks = 'CoreImage', 'Vision'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
