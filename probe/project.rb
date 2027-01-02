# Writes Touch.xcodeproj: the tests, and an empty app that Xcode wants them to belong to.
require "xcodeproj"

folder = ARGV.fetch(0)
project = Xcodeproj::Project.new(File.join(folder, "Touch.xcodeproj"))
host = project.new_target(:application, "Host", :ios, "18.0", nil, :swift)
tests = project.new_target(:ui_test_bundle, "Touch", :ios, "18.0", nil, :swift)
names = Dir.glob("*Tests.swift", base: folder).sort
{ host => ["Host.swift"], tests => names }.each do |target, files|
    target.add_file_references(files.map { |file| project.new_file(File.join(folder, file)) })
    target.build_configurations.each do |configuration|
        configuration.build_settings.merge!(
            "GENERATE_INFOPLIST_FILE" => "YES",
            "PRODUCT_BUNDLE_IDENTIFIER" => "dev.genosai.touch.#{target.name.downcase}",
            "PRODUCT_NAME" => target.name,
            "SWIFT_VERSION" => "5.0",
            "CODE_SIGN_IDENTITY" => "-",
        )
    end
end
tests.add_dependency(host)
tests.build_configurations.each { |one| one.build_settings["TEST_TARGET_NAME"] = "Host" }
project.save

scheme = Xcodeproj::XCScheme.new
scheme.add_build_target(host)
scheme.add_test_target(tests)
scheme.save_as(project.path, "Touch", true)
