package ru.krapiva.app.pets

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PetExpressionsTest {
    @Test fun reactionUsesTheCharacterAndTheAction() {
        val characters = listOf("starter_hop", "starter_cap", "starter_bottle", "starter_nettle", "starter_tap")
        val touches = characters.map { petExpression(it, PetAction.TOUCH) }
        assertEquals(5, touches.map { it.mood }.distinct().size)
        assertTrue(characters.all { petExpression(it, PetAction.TREAT).mood == PetEmotion.CONTENT })
        assertEquals(PetEmotion.SLEEPY, petExpression("starter_bottle", PetAction.IDLE).mood)
    }

    @Test fun recentPhrasesAreAvoidedWithoutSilencingSmallLibraries() {
        val a = PetPhrase("a", "Первый текст.")
        val b = PetPhrase("b", "Второй текст.")
        val c = PetPhrase("c", "Третий текст.")
        assertEquals(c, choosePetPhrase(listOf(a, b, c), listOf(a.id, b.id)))
        assertEquals(b, choosePetPhrase(listOf(a, b), listOf(a.id, b.id)))
        assertEquals(a, choosePetPhrase(listOf(a), listOf(a.id)))
        assertNull(choosePetPhrase(emptyList(), emptyList()))
    }
}
