package ru.krapiva.app.pets

import org.json.JSONObject

internal enum class PetEmotion(val caption: String) {
    JOY("Радость"), CURIOSITY("Любопытство"), SURPRISE("Удивление"), CALM("Спокойствие"),
    SLEEPY("Сонливость"), INSPIRED("Вдохновение"), PLAYFUL("Игривость"), CONTENT("Удовлетворение"),
}

internal enum class PetAction(val context: String) {
    GREET("greet"), TOUCH("touch"), TREAT("treat"), WARDROBE("wardrobe"), ROOM("room"), IDLE("room"),
}

internal data class PetExpression(val mood: PetEmotion, val clip: String)
internal data class PetPhrase(val id: String, val text: String)

internal fun petExpression(definition: String, action: PetAction): PetExpression = when (action) {
    PetAction.GREET -> when (definition) {
        "starter_bottle" -> PetExpression(PetEmotion.CALM, "blink")
        "starter_nettle" -> PetExpression(PetEmotion.CURIOSITY, "look")
        "starter_hop" -> PetExpression(PetEmotion.INSPIRED, "stretch")
        else -> PetExpression(PetEmotion.JOY, "greet")
    }
    PetAction.TOUCH -> when (definition) {
        "starter_bottle" -> PetExpression(PetEmotion.CALM, "blink")
        "starter_cap" -> PetExpression(PetEmotion.SURPRISE, "alternate")
        "starter_nettle" -> PetExpression(PetEmotion.CURIOSITY, "inspect")
        "starter_hop" -> PetExpression(PetEmotion.PLAYFUL, "react")
        else -> PetExpression(PetEmotion.JOY, "react")
    }
    PetAction.TREAT -> PetExpression(PetEmotion.CONTENT, "eat")
    PetAction.WARDROBE -> PetExpression(
        if (definition == "starter_cap" || definition == "starter_hop") PetEmotion.INSPIRED else PetEmotion.SURPRISE,
        "adjust_clothes",
    )
    PetAction.ROOM -> PetExpression(
        if (definition == "starter_bottle") PetEmotion.CALM else PetEmotion.CURIOSITY, "look",
    )
    PetAction.IDLE -> when (definition) {
        "starter_bottle" -> PetExpression(PetEmotion.SLEEPY, "yawn")
        "starter_nettle" -> PetExpression(PetEmotion.CURIOSITY, "look")
        "starter_hop" -> PetExpression(PetEmotion.INSPIRED, "stretch")
        "starter_cap" -> PetExpression(PetEmotion.CONTENT, "adjust_hat")
        else -> PetExpression(PetEmotion.PLAYFUL, "scratch")
    }
}

internal fun JSONObject.enables(action: PetAction): Boolean = when (action) {
    PetAction.GREET -> true
    PetAction.IDLE -> optBoolean("idle")
    else -> optBoolean(action.context)
}

internal fun choosePetPhrase(phrases: List<PetPhrase>, recentIds: List<String>): PetPhrase? =
    (phrases.filterNot { it.id in recentIds }.ifEmpty {
        phrases.filterNot { it.id == recentIds.firstOrNull() }
    }.ifEmpty { phrases }).randomOrNull()
