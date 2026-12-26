Pod::Spec.new do |s|
  s.name           = 'GenosPicture'
  s.version        = '1.0.0'
  s.summary        = 'A picture of a page in the web view'
  s.description    = 'What a page of the web app looks like as it opens, to show while it loads the next time'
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
