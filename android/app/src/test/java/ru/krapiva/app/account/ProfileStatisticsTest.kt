package ru.krapiva.app.account

import org.junit.Assert.assertEquals
import org.junit.Test

class ProfileStatisticsTest {
    @Test
    fun keepsLargestStylesAndCombinesTheRemainder() {
        val styles = (1..8).map { StyleShare("Style $it", it, "style-$it") }
        val preview = compactStyleShares(styles)
        assertEquals(listOf(8, 7, 6, 5, 4, 6), preview.map { it.count })
        assertEquals("other", preview.last().id)
        assertEquals("style-8", preview.first().id)
        assertEquals(styles.sumOf { it.count }, preview.sumOf { it.count })
    }
}
