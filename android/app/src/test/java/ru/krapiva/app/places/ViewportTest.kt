package ru.krapiva.app.places

import org.junit.Assert.*
import org.junit.Test

class ViewportTest {
    @Test fun returningFromDetailsRestoresOnlyAnExistingMarker() {
        val marker = VenueSelection("pub", detail = false)
        val details = marker.openDetails()
        assertTrue(details.detail)
        assertEquals(marker, details.back())
        assertNull(details.back()?.back())
        assertNull(VenueSelection("pub", detail = true).back())
        assertNull(marker.back())
    }

    @Test fun homeRecentersAfterChangingCityOrRadiusWithoutEchoingGestures() {
        val start = MapCamera(55.76, 37.61, 12.0)
        val dragged = MapCamera(59.94, 30.31, 14.0)
        assertTrue(start.shouldMoveAfter(null, followTarget = false))
        assertFalse(dragged.shouldMoveAfter(start, followTarget = false))
        assertTrue(start.shouldMoveAfter(dragged, followTarget = true))
        assertTrue(start.copy(zoom = 11.0).shouldMoveAfter(start, followTarget = true))
        assertFalse(start.copy(latitude = 55.76000001).shouldMoveAfter(start, followTarget = true))
        assertTrue(start.copy(command = 1).shouldMoveAfter(start, followTarget = false))
    }

    @Test fun gestureLeavesRadiusAndPreservesDeviceAndFilters() {
        val gps = Coordinates(55.76, 37.61)
        val start = MapCamera(gps.latitude, gps.longitude, 12.0, 7)
        val previous = PlacesState(city = "Москва", q = "бар", scope = VenueScope.SAVED, camera = start,
            origin = gps, deviceLocation = gps, next = "old", truncated = true)
        val target = MapCamera(59.94, 30.31, 14.0)
        val bounds = MapBounds.viewport(30.2, 59.9, 30.4, 60.0)
        val result = previous.inViewport(DiscoveryArea(bounds, target))
        assertTrue(start.movedTo(target))
        assertTrue(start.movedTo(start.copy(zoom = 13.0)))
        assertFalse(start.movedTo(start.copy(command = 8, latitude = 55.76000001)))
        assertNull(result.origin)
        assertEquals(gps, result.deviceLocation)
        assertEquals(bounds, result.bounds)
        assertTrue(result.inArea)
        assertEquals("", result.city)
        assertEquals("бар", result.q)
        assertEquals(VenueScope.SAVED, result.scope)
        assertEquals(target.copy(command = 7), result.camera)
        assertNull(result.next)
        assertFalse(result.truncated)
    }
}
