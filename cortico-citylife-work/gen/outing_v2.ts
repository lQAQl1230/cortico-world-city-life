function outingActivity(
  poi: CityPoi,
  weather: PlanRequest['weather'],
  favorite: boolean,
  age: number | undefined,
  variant: number,
): string {
  const rainy = weather.is_rain;
  const waitForRain = rainy && !poi.is_indoor;

  const copy: Partial<
    Record<CityPoi['category'], { place: string; action: string; hope: string }>
  > = {
    cafe: {
      place: '那家咖啡馆',
      action: '点杯热的，找个靠窗的位置坐坐',
      hope: '正好放空一小会儿',
    },
    park: {
      place: '那个公园',
      action: rainy
        ? '看看雨后的树影和叶子上的水珠'
        : '沿小路走一圈，看看树叶变了没',
      hope: '说不定能发现点新变化',
    },
    mall: {
      place: '那家商场',
      action: '挑两家店逛逛，看看最近上了什么',
      hope: '说不定能碰见合眼缘的',
    },
    food_street: {
      place: '那条小吃街',
      action: '挑两样顺眼的小食，趁热尝尝',
      hope: '没准能发现一家新摊子',
    },
    bookstore: {
      place: '那家书店',
      action: '翻几本刚上架的书，遇到喜欢的再买',
      hope: '说不定能挑到今晚的读物',
    },
    gym: {
      place: '那家健身房',
      action: '踩会儿单车，再练几个熟悉的动作',
      hope: '回来肩背也能松快点',
    },
  };

  const { place, action, hope } = copy[poi.category] ?? {
    place: '那个地方',
    action: '找个顺眼的位置待会儿，看看周围有什么',
    hope: '也算给今天换个环境',
  };

  const weatherLead = rainy
    ? waitForRain
      ? '外面下雨，等雨小些再去'
      : '外面下雨，正好去'
    : weather.temp_max_c >= 30
      ? poi.is_indoor
        ? '今天有点热，想进屋歇歇，去'
        : '今天有点热，等凉快些再去'
      : weather.temp_max_c <= 8
        ? poi.is_indoor
          ? '今天有点冷，想找个暖和的地方，去'
          : '今天有点冷，穿暖和点再去'
        : '今天不冷不热，正好去';

  const memoryLead =
    age === 1
      ? '想起昨天才去过的'
      : favorite
        ? '想起平时就爱去的'
        : age === undefined
          ? '忽然惦记起这几天没去的'
          : '想起前几天去过的';

  const render = (destination: string): string => {
    switch (variant) {
      case 1:
        return `${memoryLead}${destination}，${waitForRain ? '等雨小些再去' : '今天还想'}${action}。`;
      case 2:
        return `去${destination}，${action}，${waitForRain ? '等雨小些就动身' : hope}。`;
      default:
        return `${weatherLead}${destination}，${action}。`;
    }
  };

  const name = poi.name.replace(/[。！？.!?；;\r\n]+/g, '').trim();
  const destination =
    name && !(rainy && /散步|透气|出去走走/.test(name)) ? name : place;
  const text = render(destination);

  return Array.from(text).length <= 45 ? text : render(place);
}
