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

    @Test fun wholeFamiliesRoundTripAndDoNotLeakIntoSingleStyleSelection() {
        val old = CatalogFilters(styleId = "legacy")
        assertEquals(old, CatalogFilters.read(old.toJson()))
        val combined = CatalogFilters(styleFamilies = setOf("dark-ales", "hoppy-ales"),
            styleIds = (1..20).map(Int::toString).toSet(), country = "RU|DE", ibuMax = "60", volumeMin = "330", tried = "no")
        assertTrue(combined.validRanges())
        assertFalse(combined.copy(styleIds = combined.styleIds + "21").validRanges())
        assertEquals(combined, CatalogFilters.read(combined.forPreset(false).toJson()))
        assertEquals("dark-ales,hoppy-ales", combined.toJson().getString("styleFamilies"))
        val none = combined.singleStyle().copy(emptyGroups = setOf("styles"))
        assertTrue(none.hasConstraints())
        assertEquals(none, CatalogFilters.read(none.toJson()))
        assertTrue(none.singleStyle("legacy").emptyGroups.isEmpty())
        assertTrue(combined.singleStyle("legacy").styleFamilies.isEmpty())
        assertFalse(CatalogFilters().singleStyle().hasConstraints())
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
