import java.util.Properties

plugins {
    id("com.android.application")
}

val keystorePropsFile = rootProject.file("keystore.properties")
val keystoreProps = Properties()
val hasReleaseKey = keystorePropsFile.exists().also { exists ->
    if (exists) keystorePropsFile.inputStream().use { keystoreProps.load(it) }
}

android {
    namespace = "com.intomovies.app"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.intomovies.app"
        minSdk = 26
        targetSdk = 37
        versionCode = 17
        versionName = "1.2.14"
    }

    if (hasReleaseKey) {
        signingConfigs {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            // Uses local keystore.properties release key when present; falls back to debug for local builds.
            signingConfig = signingConfigs.getByName(if (hasReleaseKey) "release" else "debug")
        }
    }

    buildFeatures {
        buildConfig = true   // BuildConfig.VERSION_CODE, for the update check
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.18.0") // Apache-2.0; scripts in nested player frames
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0") // Apache-2.0; pull to refresh
    testImplementation("junit:junit:4.13.2") // EPL-2.0; JVM unit tests, not shipped in the APK
}
