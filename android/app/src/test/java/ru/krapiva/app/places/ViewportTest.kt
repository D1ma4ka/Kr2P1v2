package ru.krapiva.app.places

import org.junit.Assert.*
import org.junit.Test

class ViewportTest {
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
