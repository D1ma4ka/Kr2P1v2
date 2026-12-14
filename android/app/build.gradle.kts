import java.net.URI
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}
// Addresses are build configuration, never credentials or invented production endpoints.
fun apiAddress(variable: String, fallback: String = "", localHttp: Boolean = false): String {
    val raw = providers.environmentVariable(variable).orElse(fallback).get()
    if (raw.isEmpty()) return "" // staging/release tasks below require explicit configuration
    val uri = try { URI(raw) } catch (_: Exception) { error("Invalid $variable") }
    require(uri.host != null && uri.rawUserInfo == null && uri.rawQuery == null && uri.rawFragment == null) {
        "$variable must contain a host, without credentials, query or fragment"
    }
    val localHosts = setOf("10.0.2.2", "127.0.0.1", "localhost")
    require(uri.scheme == "https" || (localHttp && uri.scheme == "http" && uri.host in localHosts)) {
        "$variable requires HTTPS (debug permits only loopback/emulator HTTP)"
    }
    require(localHttp || (uri.host !in localHosts && !uri.host.matches(Regex("[0-9.]+")) && ':' !in uri.host)) {
        "$variable requires a DNS hostname"
    }
    require(uri.port == -1 || uri.port in 1..65535) { "Invalid $variable port" }
    require(raw.none { it == '"' || it == '\\' || it.isISOControl() }) { "Invalid $variable characters" }
    return raw.trimEnd('/') + "/"
}
val localProperties = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.isFile) file.inputStream().use { load(it) }
}
val mapkitKey = providers.environmentVariable("MAPKIT_API_KEY").orNull?.trim()?.takeIf(String::isNotEmpty)
    ?: localProperties.getProperty("MAPKIT_API_KEY", "").trim()
require(mapkitKey.all { it.isLetterOrDigit() || it == '-' || it == '_' }) { "Invalid MAPKIT_API_KEY format" }
val devApi = apiAddress("KRAPIVA_DEV_API_BASE_URL", "http://10.0.2.2:53000/", true)
// Side-by-side owner testing when the previous staging signing key is unavailable.
val parallelTest = providers.gradleProperty("krapivaParallelTest").map(String::toBooleanStrict).orElse(false).get()
val stagingApi = apiAddress("KRAPIVA_STAGING_API_BASE_URL")
val productionApi = apiAddress("KRAPIVA_PROD_API_BASE_URL")
val profileLinkHost = providers.environmentVariable("KRAPIVA_PROFILE_LINK_HOST").orElse("").get()
require(profileLinkHost.isEmpty() || profileLinkHost.matches(Regex("[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:[.][a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+"))) {
    "KRAPIVA_PROFILE_LINK_HOST requires a lowercase DNS hostname without a scheme, path or port"
}
fun quoted(value: String) = "\"$value\""

android {
    namespace = "ru.krapiva.app"
    compileSdk = 36
    defaultConfig {
        applicationId = "ru.krapiva.app"
        manifestPlaceholders["appLabel"] = "@string/app_name"
        minSdk = 26
        buildConfigField("String", "MAPKIT_API_KEY", quoted(mapkitKey))
        buildConfigField("String", "PROFILE_LINK_HOST", quoted(profileLinkHost))
        // A disabled alias uses an RFC 2606 reserved host solely for manifest validation.
        manifestPlaceholders["profileLinkHost"] = profileLinkHost.ifEmpty { "profile.invalid" }
        manifestPlaceholders["profileLinksEnabled"] = profileLinkHost.isNotEmpty().toString()
        targetSdk = 36
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        testInstrumentationRunnerArguments["class"] = "ru.krapiva.app.P3AcceptanceSuite"
        versionCode = 4
        versionName = "0.1.0"
    }
    buildTypes {
        debug {
            applicationIdSuffix = ".debug"; versionNameSuffix = "-p12.7"
            buildConfigField("String", "API_BASE_URL", quoted(devApi))
            buildConfigField("String", "API_ENVIRONMENT", quoted("development"))
            buildConfigField("boolean", "ALLOW_LOCAL_HTTP", "true")
        }
        create("staging") {
            initWith(getByName("debug"))
            applicationIdSuffix = if (parallelTest) ".staging.p133" else ".staging"
            versionNameSuffix = if (parallelTest) "-p13.3.1-test" else "-staging"
            if (parallelTest) manifestPlaceholders["appLabel"] = "KraPiva 13.3"
            // Sign explicitly outside Gradle. Never inherit a fresh debug key for an update.
            signingConfig = null
            isDebuggable = false
            matchingFallbacks += listOf("debug")
            buildConfigField("String", "API_BASE_URL", quoted(stagingApi))
            buildConfigField("String", "API_ENVIRONMENT", quoted("staging"))
            buildConfigField("boolean", "ALLOW_LOCAL_HTTP", "false")
        }
        release {
            buildConfigField("String", "API_BASE_URL", quoted(productionApi))
            buildConfigField("String", "API_ENVIRONMENT", quoted("production"))
            buildConfigField("boolean", "ALLOW_LOCAL_HTTP", "false")
            isMinifyEnabled = true
            isShrinkResources = true
            versionNameSuffix = "-p13.2"
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    splits {
        abi {
            isEnable = providers.gradleProperty("krapivaSplitApks").map(String::toBooleanStrict).orElse(false).get()
            reset()
            include("arm64-v8a", "armeabi-v7a", "x86_64", "x86")
            isUniversalApk = false
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
    kotlinOptions { jvmTarget = "21" }
    buildFeatures { compose = true; buildConfig = true }
    // Correctness errors fail CI; version advisories remain visible in its lint report.
    lint { abortOnError = true; warningsAsErrors = false; checkReleaseBuilds = true }
}
androidComponents.onVariants(androidComponents.selector().withBuildType("staging")) { variant ->
    variant.outputs.forEach { output -> output.versionCode.set(10) }
}
androidComponents.onVariants(androidComponents.selector().withBuildType("release")) { variant ->
    variant.outputs.forEach { output -> output.versionCode.set(6) }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.04.01"))
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.core:core-splashscreen:1.0.1")
    implementation("androidx.credentials:credentials:1.5.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.5.0")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-ktx:2.8.7")
    implementation("androidx.camera:camera-camera2:1.4.2")
    implementation("androidx.camera:camera-lifecycle:1.4.2")
    implementation("androidx.camera:camera-view:1.4.2")
    implementation("com.google.zxing:core:3.5.3")
    implementation("com.yandex.android:maps.mobile:4.45.0-lite")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("com.vaadin.external.google:android-json:0.0.20131108.vaadin1")
    androidTestImplementation(platform("androidx.compose:compose-bom:2025.04.01"))
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test.uiautomator:uiautomator:2.3.0")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
}

// A fresh PostgreSQL fixture is part of the opt-in host journey.
tasks.withType<Test>().configureEach {
    val stand = providers.environmentVariable("KRAPIVA_SMART_BAR_TEST_BACKEND")
    inputs.property("smartBarBackendEnabled", stand.isPresent)
    outputs.upToDateWhen { !stand.isPresent }
}

// Missing staging/production addresses must not silently produce unusable builds.
tasks.matching { it.name in setOf("preStagingBuild", "generateStagingBuildConfig") }.configureEach {
    doFirst { require(stagingApi.isNotEmpty()) { "Set KRAPIVA_STAGING_API_BASE_URL" } }
}
tasks.matching { it.name in setOf("preReleaseBuild", "generateReleaseBuildConfig") }.configureEach {
    doFirst { require(productionApi.isNotEmpty()) { "Set KRAPIVA_PROD_API_BASE_URL" } }
}

val copyPetRigs by tasks.registering(Sync::class) {
    from(rootProject.file("../assets/pets")) {
        include("catalog.json", "rigs/**", "motion.json")
        into("pets")
    }
    into(layout.buildDirectory.dir("generated/petAssets"))
}
android.sourceSets.getByName("main").assets.srcDir(copyPetRigs.map { it.destinationDir })
tasks.named("preBuild") { dependsOn(copyPetRigs) }
