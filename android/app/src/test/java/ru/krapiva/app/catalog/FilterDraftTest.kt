package ru.krapiva.app.catalog

import org.junit.Assert.*
import org.junit.Test

class FilterDraftTest {
    @Test fun omitAccidentalQueryAndKeepConditions() {
        val filter = CatalogFilters(q = "Заговор", sort = "relevance", styleIds = setOf("b", "a"),
            breweryId = "legacy", abvMin = "3.5", tried = "no")
        assertEquals(filter, CatalogFilters.read(filter.forPreset(true).toJson()))
        assertEquals(filter.copy(q = "", sort = "newest"), CatalogFilters.read(filter.forPreset(false).toJson()))
        assertEquals("Заговор", filter.q)
    }

    @Test fun rejectInvalidBoundsBeforeSubmission() {
        assertTrue(CatalogFilters().validRanges())
        assertTrue(CatalogFilters(abvMin = "0", abvMax = "100", ratingMin = "4.75").validRanges())
        assertFalse(CatalogFilters(abvMin = "5", abvMax = "4.9").validRanges())
        for (invalid in listOf("-1", "5.01", "NaN", "4.", "3.141")) {
            assertFalse(CatalogFilters(personalRatingMin = invalid).validRanges())
        }
    }
}
