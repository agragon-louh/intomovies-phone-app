plugins {
    id("com.android.application")
}

android {
    namespace = "com.intomovies.app"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.intomovies.app"
        minSdk = 26
        targetSdk = 37
        versionCode = 2
        versionName = "1.1"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            // Signed with this PC's debug key so it installs directly; fine for family use.
            signingConfig = signingConfigs.getByName("debug")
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
