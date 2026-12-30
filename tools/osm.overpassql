[out:json][timeout:180][bbox:18.9130,72.8170,18.9460,72.8420];
(
  way["building"]; relation["building"]; way["building:part"]; relation["building:part"];
  way["highway"]; way["railway"~"rail|platform"]; way["natural"]; relation["natural"];
  way["leisure"]; relation["leisure"]; way["landuse"]; relation["landuse"];
  way["amenity"]; way["man_made"]; way["barrier"]; way["tourism"]; way["historic"]; way["place"]; relation["place"];
  node["highway"~"traffic_signals|bus_stop|street_lamp|crossing"]; node["natural"="tree"];
  node["amenity"]; node["shop"]; node["tourism"]; node["historic"]; node["railway"="station"]; node["place"];
);
out body; >; out skel qt;
